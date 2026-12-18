const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
});
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const enc = new TextEncoder();
const cookieName = "omas_session";

function cookieValue(request, name) {
  const raw = request.headers.get("Cookie") || "";
  const pair = raw.split(";").map(v => v.trim()).find(v => v.startsWith(name + "="));
  return pair ? decodeURIComponent(pair.slice(name.length + 1)) : null;
}
function setCookie(value, maxAge) {
  return `${cookieName}=${encodeURIComponent(value)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}
async function passwordHash(password, saltB64, iterations = 310000) {
  const salt = saltB64 ? Uint8Array.from(atob(saltB64), c => c.charCodeAt(0)) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256);
  return { hash: btoa(String.fromCharCode(...new Uint8Array(bits))), salt: btoa(String.fromCharCode(...salt)), iterations };
}
async function currentUser(request, env) {
  const token = cookieValue(request, cookieName);
  if (!token) return null;
  const session = await env.DB.prepare("SELECT user_id FROM sessions WHERE id = ? AND expires_at > ?").bind(token, now()).first();
  if (!session) return null;
  return env.DB.prepare("SELECT id, employee_code, name, email, role, designation, department FROM users WHERE id = ? AND is_active = 1").bind(session.user_id).first();
}
async function requireUser(request, env) {
  const user = await currentUser(request, env);
  return user ? { user } : { response: json({ error: "براہِ کرم پہلے لاگ اِن کریں۔" }, 401) };
}
async function handle(request, env) {
  const url = new URL(request.url), path = url.pathname, method = request.method;
  if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);

  if (path === "/api/status" && method === "GET") {
    const row = await env.DB.prepare("SELECT COUNT(*) AS count FROM users").first();
    return json({ ok: true, bootstrapped: row.count > 0, app: "OMAS" });
  }
  if (path === "/api/bootstrap" && method === "POST") {
    const count = await env.DB.prepare("SELECT COUNT(*) AS count FROM users").first();
    if (count.count > 0) return json({ error: "ابتدائی Super Admin پہلے ہی بنایا جا چکا ہے۔" }, 409);
    const body = await request.json();
    const { employee_code, name, email, password, bootstrap_key } = body;
    if (!employee_code || !name || !email || !password || !bootstrap_key || password.length < 12) return json({ error: "تمام خانے پُر کریں؛ پاس ورڈ کم از کم 12 حروف کا ہو۔" }, 400);
    if (!env.BOOTSTRAP_KEY || bootstrap_key !== env.BOOTSTRAP_KEY) return json({ error: "Bootstrap key درست نہیں۔" }, 403);
    const p = await passwordHash(password);
    const userId = id();
    await env.DB.prepare("INSERT INTO users (id, employee_code, name, email, password_hash, password_salt, password_iterations, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'super_admin', ?)").bind(userId, employee_code.trim(), name.trim(), email.trim().toLowerCase(), p.hash, p.salt, p.iterations, now()).run();
    return json({ ok: true, message: "Super Admin بن گیا ہے۔ اب لاگ اِن کریں۔" });
  }
  if (path === "/api/login" && method === "POST") {
    const body = await request.json();
    const user = await env.DB.prepare("SELECT * FROM users WHERE employee_code = ? AND is_active = 1").bind(String(body.employee_code || "").trim()).first();
    if (!user) return json({ error: "آئی ڈی یا پاس ورڈ درست نہیں۔" }, 401);
    const p = await passwordHash(String(body.password || ""), user.password_salt, user.password_iterations);
    if (p.hash !== user.password_hash) return json({ error: "آئی ڈی یا پاس ورڈ درست نہیں۔" }, 401);
    const token = id(), expires = new Date(Date.now() + 7 * 86400000).toISOString();
    await env.DB.prepare("INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").bind(token, user.id, expires, now()).run();
    return json({ ok: true, user: { id: user.id, name: user.name, role: user.role } }, 200, { "set-cookie": setCookie(token, 604800) });
  }
  if (path === "/api/logout" && method === "POST") {
    const token = cookieValue(request, cookieName);
    if (token) await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(token).run();
    return json({ ok: true }, 200, { "set-cookie": setCookie("", 0) });
  }
  if (path === "/api/me" && method === "GET") {
    const user = await currentUser(request, env);
    return user ? json({ user }) : json({ user: null }, 401);
  }
  const auth = await requireUser(request, env);
  if (auth.response) return auth.response;
  const user = auth.user;

  if (path === "/api/tasks" && method === "GET") {
    const rows = await env.DB.prepare("SELECT t.*, u.name AS assignee_name FROM tasks t LEFT JOIN users u ON u.id=t.assigned_to ORDER BY t.created_at DESC LIMIT 250").all();
    return json({ tasks: rows.results });
  }
  if (path === "/api/tasks" && method === "POST") {
    const b = await request.json();
    if (!b.title?.trim()) return json({ error: "کام کا عنوان ضروری ہے۔" }, 400);
    const taskId = id();
    await env.DB.prepare("INSERT INTO tasks (id,title,description,assigned_to,created_by,priority,status,due_date,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(taskId,b.title.trim(),b.description || null,b.assigned_to || null,user.id,b.priority || "normal","pending",b.due_date || null,now(),now()).run();
    return json({ ok: true, id: taskId }, 201);
  }
  if (path === "/api/tasks/update" && method === "POST") {
    const b = await request.json();
    if (!["pending","in_progress","completed","cancelled"].includes(b.status)) return json({ error: "Status درست نہیں۔" }, 400);
    await env.DB.prepare("UPDATE tasks SET status=?,updated_at=? WHERE id=?").bind(b.status,now(),b.id).run();
    return json({ ok: true });
  }
  if (path === "/api/contacts" && method === "GET") {
    const rows = await env.DB.prepare("SELECT * FROM contacts ORDER BY name LIMIT 500").all();
    return json({ contacts: rows.results });
  }
  if (path === "/api/contacts" && method === "POST") {
    const b = await request.json();
    if (!b.name?.trim()) return json({ error: "نام ضروری ہے۔" }, 400);
    await env.DB.prepare("INSERT INTO contacts (id,name,designation,department,phone,whatsapp,email,location,notes,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(id(),b.name.trim(),b.designation||null,b.department||null,b.phone||null,b.whatsapp||null,b.email||null,b.location||null,b.notes||null,user.id,now()).run();
    return json({ ok: true }, 201);
  }
  if (path === "/api/followups" && method === "GET") {
    const rows = await env.DB.prepare("SELECT f.*,u.name AS responsible_name FROM followups f LEFT JOIN users u ON u.id=f.responsible_user ORDER BY f.due_date LIMIT 250").all();
    return json({ followups: rows.results });
  }
  if (path === "/api/followups" && method === "POST") {
    const b = await request.json();
    if (!b.title?.trim()) return json({ error: "فالو اَپ کا عنوان ضروری ہے۔" }, 400);
    await env.DB.prepare("INSERT INTO followups (id,title,details,responsible_user,due_date,created_by,created_at) VALUES (?,?,?,?,?,?,?)").bind(id(),b.title.trim(),b.details||null,b.responsible_user||null,b.due_date||null,user.id,now()).run();
    return json({ ok: true }, 201);
  }
  if (path === "/api/users" && method === "GET" && user.role === "super_admin") {
    const rows = await env.DB.prepare("SELECT id,employee_code,name,email,role,designation,department,is_active,created_at FROM users ORDER BY created_at DESC").all();
    return json({ users: rows.results });
  }
  return json({ error: "یہ سہولت ابھی اس ابتدائی ورژن میں شامل نہیں۔" }, 404);
}
export default {
  async fetch(request, env) {
    try { return await handle(request, env); }
    catch (error) { return json({ error: "سسٹم میں عارضی مسئلہ پیش آیا۔", detail: env.ENVIRONMENT === "development" ? String(error) : undefined }, 500); }
  }
};
