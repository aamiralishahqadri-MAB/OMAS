import pg from "pg";
import { getStore } from "@netlify/blobs";
import { getConnectionString } from "@netlify/database";
import {
  randomBytes, randomUUID, createHash, scryptSync, timingSafeEqual
} from "node:crypto";

const { Pool } = pg;
let pool;
function db() {
  if (!pool) pool = new Pool({ connectionString: getConnectionString(), max: 3, ssl: { rejectUnauthorized: false } });
  return pool;
}
const hash = (v) => createHash("sha256").update(v).digest("hex");
const passHash = (password, salt = randomBytes(16).toString("hex")) =>
  `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
const passOK = (password, stored) => {
  const [salt, key] = (stored || "").split(":");
  if (!salt || !key) return false;
  const a = scryptSync(password, salt, 64), b = Buffer.from(key, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
};
const cookie = (token, maxAge) =>
  `omas_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
const parseCookie = (h = "") => Object.fromEntries(h.split(";").map(x => x.trim().split(/=(.*)/s).slice(0,2))).omas_session;
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { "content-type":"application/json; charset=utf-8", "cache-control":"no-store", ...headers }
});
const body = async (req) => { try { return await req.json(); } catch { return {}; } };
const isAdmin = u => ["super_admin","admin"].includes(u.role);
const canSeeTask = (u,t) => isAdmin(u) || t.created_by===u.id || t.assigned_to===u.id || t.supervisor_id===u.id || (u.department_id && t.department_id===u.department_id);
async function getUser(req) {
  const token = parseCookie(req.headers.get("cookie") || "");
  if (!token) return null;
  const { rows } = await db().query(
    `select u.id,u.employee_code,u.full_name_en,u.full_name_ur,u.email,u.phone,u.role,u.department_id,u.reports_to,u.preferred_language
     from sessions s join users u on u.id=s.user_id
     where s.token_hash=$1 and s.expires_at>now() and u.is_active=true`,
    [hash(token)]
  );
  return rows[0] || null;
}
async function audit(user, action, table, id, details={}) {
  await db().query(`insert into audit_logs(actor_id,action,table_name,record_id,details) values($1,$2,$3,$4,$5)`,
    [user?.id || null, action, table, id || null, JSON.stringify(details)]);
}
async function handler(req) {
  const url = new URL(req.url);
  const action = url.pathname.split("/").filter(Boolean).pop();
  const method = req.method;
  if (method === "OPTIONS") return new Response(null,{status:204,headers:{ "access-control-allow-origin":"*", "access-control-allow-headers":"content-type", "access-control-allow-methods":"GET,POST,PATCH,DELETE" }});
  const client = db();

  if (action === "health") return json({ok:true,app:"OMAS"});
  if (action === "bootstrap" && method === "POST") {
    const b = await body(req);
    if (!process.env.OMAS_BOOTSTRAP_SECRET || b.secret !== process.env.OMAS_BOOTSTRAP_SECRET)
      return json({error:"Invalid bootstrap secret"},401);
    const { rows: existing } = await client.query("select count(*)::int as n from users");
    if (existing[0].n) return json({error:"Bootstrap is already completed"},409);
    if (!b.email || !b.password || !b.employee_code || !b.full_name_en) return json({error:"Missing required fields"},400);
    const r = await client.query(
      `insert into users(employee_code,full_name_en,full_name_ur,email,phone,password_hash,role)
       values($1,$2,$3,$4,$5,$6,'super_admin') returning id,employee_code,full_name_en,email,role`,
      [b.employee_code,b.full_name_en,b.full_name_ur||null,b.email.toLowerCase(),b.phone||null,passHash(b.password)]
    );
    return json({user:r.rows[0]},201);
  }

  if (action === "login" && method === "POST") {
    const b = await body(req);
    const { rows } = await client.query("select * from users where lower(email)=lower($1) and is_active=true",[b.email||""]);
    if (!rows[0] || !passOK(b.password||"",rows[0].password_hash)) return json({error:"Email or password is incorrect"},401);
    const token = randomBytes(32).toString("base64url");
    await client.query("insert into sessions(user_id,token_hash,expires_at) values($1,$2,now()+interval '7 days')",[rows[0].id,hash(token)]);
    await audit(rows[0],"login","sessions",null);
    const {password_hash,...safe}=rows[0];
    return json({user:safe},200,{ "set-cookie":cookie(token,604800) });
  }

  if (action === "logout" && method === "POST") {
    const token=parseCookie(req.headers.get("cookie")||"");
    if(token) await client.query("delete from sessions where token_hash=$1",[hash(token)]);
    return json({ok:true},200,{ "set-cookie":cookie("",0) });
  }

  const user = await getUser(req);
  if (!user) return json({error:"Authentication required"},401);

  if (action === "me" && method === "GET") return json({user});
  if (action === "departments" && method === "GET") {
    const q = isAdmin(user)
      ? client.query("select id,name_en,name_ur,parent_id,head_user_id from departments where is_active=true order by name_en")
      : client.query("select id,name_en,name_ur,parent_id,head_user_id from departments where is_active=true and (id=$1 or parent_id=$1) order by name_en",[user.department_id]);
    return json({departments:(await q).rows});
  }
  if (action === "departments" && method === "POST") {
    if (!isAdmin(user)) return json({error:"Admin permission required"},403);
    const b=await body(req);
    const r=await client.query("insert into departments(name_en,name_ur,parent_id) values($1,$2,$3) returning *",[b.name_en,b.name_ur||null,b.parent_id||null]);
    await audit(user,"create","departments",r.rows[0].id);
    return json({department:r.rows[0]},201);
  }
  if (action === "users" && method === "GET") {
    if (!isAdmin(user) && !["department_head","supervisor"].includes(user.role)) return json({error:"Permission denied"},403);
    const params=[]; let sql="select id,employee_code,full_name_en,full_name_ur,email,phone,role,department_id,reports_to,is_active from users";
    if (!isAdmin(user)) { params.push(user.department_id); sql+=" where department_id=$1"; }
    sql+=" order by full_name_en";
    return json({users:(await client.query(sql,params)).rows});
  }
  if (action === "users" && method === "POST") {
    if (!isAdmin(user)) return json({error:"Admin permission required"},403);
    const b=await body(req);
    if (!b.email || !b.password || !b.employee_code || !b.full_name_en || !b.department_id)
      return json({error:"Name, employee code, email, password and department are required"},400);
    if (!["admin","department_head","supervisor","member"].includes(b.role)) return json({error:"Invalid role"},400);
    const r=await client.query(
      `insert into users(employee_code,full_name_en,full_name_ur,email,phone,password_hash,role,department_id,reports_to)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9)
       returning id,employee_code,full_name_en,email,role,department_id`,
      [b.employee_code,b.full_name_en,b.full_name_ur||null,b.email.toLowerCase(),b.phone||null,passHash(b.password),b.role,b.department_id,b.reports_to||null]
    );
    await audit(user,"create","users",r.rows[0].id);
    return json({user:r.rows[0]},201);
  }

  // Contact Directory: independent contacts, including people without OMAS login accounts.
  if (action === "contacts" && method === "GET") {
    if (!isAdmin(user) && !["department_head","supervisor"].includes(user.role))
      return json({error:"Permission denied"},403);
    const params=[]; let where="";
    if (!isAdmin(user)) { params.push(user.department_id); where="where c.department_id=$1"; }
    const {rows}=await client.query(
      `select c.id,c.full_name,c.designation,c.department_id,c.phone,c.whatsapp_number,c.email,c.location,c.notes,
       c.linked_user_id,c.is_active,c.created_at,d.name_en as department_name,
       u.full_name_en as linked_user_name
       from contact_directory c
       left join departments d on d.id=c.department_id
       left join users u on u.id=c.linked_user_id
       ${where} order by c.full_name limit 500`,params);
    return json({contacts:rows});
  }
  if (action === "contacts" && method === "POST") {
    if (!isAdmin(user)) return json({error:"Admin permission required"},403);
    const b=await body(req);
    if (!String(b.full_name||"").trim()) return json({error:"Contact name is required"},400);
    const r=await client.query(
      `insert into contact_directory(full_name,designation,department_id,phone,whatsapp_number,email,location,notes,linked_user_id,is_active,created_by)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`,
      [b.full_name.trim(),b.designation||null,b.department_id||null,b.phone||null,b.whatsapp_number||null,
       b.email||null,b.location||null,b.notes||null,b.linked_user_id||null,b.is_active!==false,user.id]);
    await audit(user,"create","contact_directory",r.rows[0].id);
    return json({contact:r.rows[0]},201);
  }
  if (action === "contact" && method === "PATCH") {
    if (!isAdmin(user)) return json({error:"Admin permission required"},403);
    const b=await body(req);
    if (!b.id || !String(b.full_name||"").trim()) return json({error:"Contact id and name are required"},400);
    const r=await client.query(
      `update contact_directory set full_name=$1,designation=$2,department_id=$3,phone=$4,whatsapp_number=$5,
       email=$6,location=$7,notes=$8,linked_user_id=$9,is_active=$10 where id=$11 returning *`,
      [b.full_name.trim(),b.designation||null,b.department_id||null,b.phone||null,b.whatsapp_number||null,
       b.email||null,b.location||null,b.notes||null,b.linked_user_id||null,b.is_active!==false,b.id]);
    if (!r.rows[0]) return json({error:"Contact not found"},404);
    await audit(user,"update","contact_directory",b.id,{is_active:r.rows[0].is_active});
    return json({contact:r.rows[0]});
  }


  // Meeting register and reviewed action items. PDF/OCR waits for a configured file store.

  // Authenticated PDF upload/download. The function is the access-control gate for private Blobs.
  if (action === "meeting-documents" && method === "GET") {
    if (!isAdmin(user) && !["department_head","supervisor"].includes(user.role)) return json({error:"Permission denied"},403);
    const params=[];let where="";
    if(!isAdmin(user)){params.push(user.department_id);where="where m.department_id=$1";}
    const {rows}=await client.query(`select md.id,md.meeting_id,md.file_name,md.file_size_bytes,md.processing_status,md.created_at,m.title as meeting_title from meeting_documents md join meetings m on m.id=md.meeting_id ${where} order by md.created_at desc limit 300`,params);
    return json({documents:rows});
  }
  if (action === "meeting-document-upload" && method === "POST") {
    if (!isAdmin(user) && !["department_head","supervisor"].includes(user.role)) return json({error:"Permission denied"},403);
    const form=await req.formData();const file=form.get("file");const meetingId=String(form.get("meeting_id")||"");
    if(!file || typeof file.arrayBuffer!=="function" || !meetingId) return json({error:"Meeting and PDF file are required"},400);
    if(file.size<8 || file.size>4*1024*1024) return json({error:"PDF must be smaller than 4 MB"},413);
    const {rows:mr}=await client.query("select id,department_id from meetings where id=$1",[meetingId]);const meeting=mr[0];
    if(!meeting || (!isAdmin(user)&&meeting.department_id!==user.department_id)) return json({error:"Meeting not found or permission denied"},404);
    const buffer=Buffer.from(await file.arrayBuffer());
    if(buffer.subarray(0,5).toString("ascii")!=="%PDF-") return json({error:"The selected file is not a valid PDF"},400);
    const id=randomUUID(),key=`meeting-documents/${id}.pdf`;
    const store=getStore({name:"omas-meeting-documents",consistency:"strong"});
    await store.set(key,buffer,{metadata:{meeting_id:meetingId,document_id:id,uploaded_by:user.id}});
    try {
      await client.query("insert into meeting_documents(id,meeting_id,file_name,storage_path,mime_type,file_size_bytes,processing_status,uploaded_by) values($1,$2,$3,$4,'application/pdf',$5,'pending',$6)",
        [id,meetingId,String(file.name||"meeting.pdf").replace(/[\\/\\\\\r\n]/g,"_").slice(0,180),key,file.size,user.id]);
    } catch(e) { await store.delete(key); throw e; }
    await audit(user,"upload","meeting_documents",id,{meeting_id:meetingId,file_size_bytes:file.size});
    return json({ok:true,document:{id,meeting_id:meetingId,file_name:file.name||"meeting.pdf",file_size_bytes:file.size,processing_status:"pending"}},201);
  }
  if (action === "meeting-document" && method === "GET") {
    if (!isAdmin(user) && !["department_head","supervisor"].includes(user.role)) return json({error:"Permission denied"},403);
    const id=url.searchParams.get("id")||"";
    const params=[id];let scope="";
    if(!isAdmin(user)){params.push(user.department_id);scope="and m.department_id=$2";}
    const {rows}=await client.query(`select md.id,md.file_name,md.storage_path,m.department_id from meeting_documents md join meetings m on m.id=md.meeting_id where md.id=$1 ${scope}`,params);
    const doc=rows[0];if(!doc)return json({error:"Document not found or permission denied"},404);
    const store=getStore({name:"omas-meeting-documents",consistency:"strong"});
    const bytes=await store.get(doc.storage_path,{type:"arrayBuffer"});
    if(!bytes)return json({error:"Stored PDF file was not found"},404);
    const safeName=String(doc.file_name||"meeting.pdf").replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,120)||"meeting.pdf";
    return new Response(bytes,{status:200,headers:{"content-type":"application/pdf","content-length":String(bytes.byteLength),"content-disposition":`attachment; filename="${safeName}"`,"cache-control":"private, no-store","x-content-type-options":"nosniff"}});
  }

  if (action === "meetings" && method === "GET") {
    if (!isAdmin(user) && !["department_head","supervisor"].includes(user.role)) return json({error:"Permission denied"},403);
    const params=[];let where="";if(!isAdmin(user)){params.push(user.department_id);where="where m.department_id=$1";}
    const {rows}=await client.query(`select m.*,d.name_en as department_name from meetings m left join departments d on d.id=m.department_id ${where} order by m.meeting_date desc nulls last,m.created_at desc limit 200`,params);
    return json({meetings:rows});
  }
  if (action === "meetings" && method === "POST") {
    if (!isAdmin(user) && !["department_head","supervisor"].includes(user.role)) return json({error:"Permission denied"},403);
    const b=await body(req),departmentId=b.department_id||user.department_id;
    if(!String(b.title||"").trim())return json({error:"Meeting title is required"},400);
    if(!departmentId)return json({error:"Please select a department for this meeting"},400);
    if(!isAdmin(user)&&departmentId!==user.department_id)return json({error:"You can create meetings only in your department"},403);
    const {rows}=await client.query("insert into meetings(title,meeting_date,venue,department_id,minutes,created_by) values($1,$2,$3,$4,$5,$6) returning *",[b.title.trim(),b.meeting_date||null,b.venue||null,departmentId||null,b.minutes||null,user.id]);
    await audit(user,"create","meetings",rows[0].id);return json({meeting:rows[0]},201);
  }
  if (action === "meeting-actions" && method === "GET") {
    if (!isAdmin(user) && !["department_head","supervisor"].includes(user.role)) return json({error:"Permission denied"},403);
    const params=[];let where="";if(!isAdmin(user)){params.push(user.department_id);where="where m.department_id=$1";}
    const {rows}=await client.query(`select a.*,m.title as meeting_title,c.full_name as contact_name from meeting_action_items a join meetings m on m.id=a.meeting_id left join contact_directory c on c.id=a.contact_id ${where} order by a.created_at desc limit 300`,params);
    return json({actions:rows});
  }
  if (action === "meeting-actions" && method === "POST") {
    if (!isAdmin(user) && !["department_head","supervisor"].includes(user.role)) return json({error:"Permission denied"},403);
    const b=await body(req);const {rows:mr}=await client.query("select * from meetings where id=$1",[b.meeting_id]);const m=mr[0];
    if(!m||(!isAdmin(user)&&m.department_id!==user.department_id))return json({error:"Meeting not found or permission denied"},404);
    if(!String(b.task_title||"").trim())return json({error:"Decision/task description is required"},400);
    if(b.contact_id){const {rows:cr}=await client.query("select id from contact_directory where id=$1 and (department_id=$2 or $3=true)",[b.contact_id,m.department_id,isAdmin(user)]);if(!cr[0])return json({error:"Selected contact is not available in this department"},400);}
    const {rows}=await client.query("insert into meeting_action_items(meeting_id,task_title,responsible_name,contact_id,deadline,review_status) values($1,$2,$3,$4,$5,'pending') returning *",[m.id,b.task_title.trim(),b.responsible_name||null,b.contact_id||null,b.deadline||null]);
    await audit(user,"create","meeting_action_items",rows[0].id);return json({action:rows[0]},201);
  }
  if (action === "meeting-action" && method === "PATCH") {
    const b=await body(req);if(!["approved","rejected"].includes(b.status))return json({error:"Invalid review status"},400);
    const {rows}=await client.query("select a.*,m.department_id from meeting_action_items a join meetings m on m.id=a.meeting_id where a.id=$1",[b.id]);const item=rows[0];
    if(!item||(!isAdmin(user)&&(!["department_head","supervisor"].includes(user.role)||item.department_id!==user.department_id)))return json({error:"Decision not found or permission denied"},404);
    if(item.review_status!=="pending")return json({error:"This decision has already been reviewed"},409);
    if(b.status==="rejected"){await client.query("update meeting_action_items set review_status='rejected' where id=$1",[item.id]);await audit(user,"reject","meeting_action_items",item.id);return json({ok:true,review_status:"rejected"});}
    const {rows:tr}=await client.query("insert into tasks(title_en,department_id,created_by,assigned_contact_id,deadline) values($1,$2,$3,$4,$5) returning *",[item.task_title,item.department_id,user.id,item.contact_id,item.deadline]);
    const task=tr[0];await client.query("insert into task_updates(task_id,updated_by,status,progress,remarks) values($1,$2,'pending',0,'Created from approved meeting decision')",[task.id,user.id]);
    await client.query("update meeting_action_items set review_status='converted',task_id=$1 where id=$2 and review_status='pending'",[task.id,item.id]);
    await audit(user,"approve_and_convert","meeting_action_items",item.id,{task_id:task.id});return json({ok:true,review_status:"converted",task_id:task.id},201);
  }

  if (action === "tasks" && method === "GET") {
    const params=[]; let where="";
    if (!isAdmin(user)) {
      params.push(user.id,user.id,user.id,user.department_id);
      where="where (t.created_by=$1 or t.assigned_to=$2 or t.supervisor_id=$3 or t.department_id=$4)";
    }
    const {rows}=await client.query(
      `select t.*,d.name_en as department_name,coalesce(a.full_name_en,ac.full_name) as assignee_name,c.full_name_en as creator_name
       from tasks t join departments d on d.id=t.department_id
       left join users a on a.id=t.assigned_to left join contact_directory ac on ac.id=t.assigned_contact_id left join users c on c.id=t.created_by
       ${where} order by t.created_at desc limit 300`,params);
    return json({tasks:rows});
  }
  if (action === "tasks" && method === "POST") {
    const b=await body(req);
    if (!b.title_en || !b.department_id) return json({error:"Task title and department are required"},400);
    if (!isAdmin(user) && b.department_id!==user.department_id) return json({error:"You can create tasks only in your department"},403);
    const r=await client.query(
      `insert into tasks(title_en,title_ur,description,department_id,created_by,assigned_to,supervisor_id,approval_role,priority,deadline,next_followup_at)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`,
      [b.title_en,b.title_ur||null,b.description||null,b.department_id,user.id,b.assigned_to||null,b.supervisor_id||null,b.approval_role||"supervisor",b.priority||"normal",b.deadline||null,b.next_followup_at||null]
    );
    await client.query("insert into task_updates(task_id,updated_by,status,progress,remarks) values($1,$2,'pending',0,'Task created')",[r.rows[0].id,user.id]);
    if (b.assigned_to) await client.query(
      `insert into notifications(user_id,task_id,title_en,title_ur,body_en,body_ur,channel)
       values($1,$2,'New task assigned','نیا کام تفویض ہوا',$3,$4,'inapp')`,
      [b.assigned_to,r.rows[0].id,b.title_en,"آپ کو ایک نیا کام تفویض کیا گیا ہے۔"]);
    await audit(user,"create","tasks",r.rows[0].id,{task_code:r.rows[0].task_code});
    return json({task:r.rows[0]},201);
  }
  if (action === "task" && method === "PATCH") {
    const b=await body(req);
    const {rows}=await client.query("select * from tasks where id=$1",[b.id]);
    const t=rows[0]; if(!t) return json({error:"Task not found"},404);
    if(!canSeeTask(user,t)) return json({error:"Permission denied"},403);
    const canManage=isAdmin(user)||t.created_by===user.id||t.supervisor_id===user.id||
      (user.role==="department_head" && user.department_id===t.department_id);
    const status=b.status||t.status, progress=b.progress ?? t.progress;
    if(["approved","rejected","changes_requested"].includes(status)) {
      const { rows: deptRows } = await client.query("select head_user_id from departments where id=$1",[t.department_id]);
      const isAssignedSupervisor = t.approval_role==="supervisor" && t.supervisor_id===user.id;
      const isDeptHead = t.approval_role==="department_head" && deptRows[0]?.head_user_id===user.id;
      const isAdminApprover = t.approval_role==="admin" && isAdmin(user);
      if(!(isAssignedSupervisor || isDeptHead || isAdminApprover))
        return json({error:"Only the configured approver can approve or reject this task"},403);
    }
    if(!canManage && !(t.assigned_to===user.id && ["in_progress","submitted","on_hold"].includes(status)))
      return json({error:"You cannot change this task"},403);
    await client.query(
      `update tasks set status=$1,progress=$2,deadline=coalesce($3,deadline),next_followup_at=$4,
       completed_at=case when $1='approved' then now() else completed_at end where id=$5`,
      [status,progress,b.deadline||null,b.next_followup_at||null,t.id]);
    await client.query("insert into task_updates(task_id,updated_by,status,progress,remarks) values($1,$2,$3,$4,$5)",
      [t.id,user.id,status,progress,b.remarks||null]);
    if(status==="submitted") {
      const approverRole=b.approval_role||t.approval_role;
      await client.query("insert into task_approvals(task_id,requested_by,approver_id,approver_role) values($1,$2,$3,$4)",
        [t.id,user.id,t.supervisor_id,approverRole]);
    }
    await audit(user,"update","tasks",t.id,{status,progress});
    return json({ok:true});
  }
  if (action === "followups" && method === "GET") {
    const params=[]; let where="";
    if(!isAdmin(user)){params.push(user.id,user.id,user.department_id);where="where (f.responsible_user_id=$1 or f.created_by=$2 or t.department_id=$3)";}
    const {rows}=await client.query(
      `select f.*,t.task_code,t.title_en,t.title_ur from followups f join tasks t on t.id=f.task_id ${where}
       order by f.followup_at desc limit 250`,params);
    return json({followups:rows});
  }
  if (action === "followups" && method === "POST") {
    const b=await body(req);
    const {rows}=await client.query("select * from tasks where id=$1",[b.task_id]);
    if(!rows[0]||!canSeeTask(user,rows[0])) return json({error:"Task not found or permission denied"},404);
    const r=await client.query(
      "insert into followups(task_id,responsible_user_id,followup_at,created_by,next_followup_at) values($1,$2,$3,$4,$5) returning *",
      [b.task_id,b.responsible_user_id||rows[0].assigned_to||user.id,b.followup_at,user.id,b.next_followup_at||null]);
    return json({followup:r.rows[0]},201);
  }
  if (action === "reports" && method === "GET") {
    const params=[];let where="";
    if(!isAdmin(user)){params.push(user.department_id);where="where department_id=$1";}
    const {rows}=await client.query(
      `select d.id,d.name_en,count(t.id)::int as total,
       count(t.id) filter(where t.status='approved')::int as completed,
       count(t.id) filter(where t.deadline<current_date and t.status not in ('approved','cancelled'))::int as overdue,
       coalesce(round(avg(t.progress)),0)::int as avg_progress
       from departments d left join tasks t on t.department_id=d.id
       ${where} group by d.id,d.name_en order by d.name_en`,params);
    return json({reports:rows});
  }
  if (action === "notifications" && method === "GET") {
    const {rows}=await client.query("select * from notifications where user_id=$1 order by created_at desc limit 100",[user.id]);
    return json({notifications:rows});
  }
  if (action === "notification-read" && method === "POST") {
    const b=await body(req);
    await client.query("update notifications set status='read',read_at=now() where id=$1 and user_id=$2",[b.id,user.id]);
    return json({ok:true});
  }
  return json({error:"Route not found"},404);
}

export default async (req) => {
  try { return await handler(req); }
  catch (e) { console.error("OMAS API error",e); return json({error:"Server error. Check Netlify function logs."},500); }
};
