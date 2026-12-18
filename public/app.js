const $ = id => document.getElementById(id);
let me=null, departments=[], users=[], tasks=[], contacts=[], meetings=[], meetingActions=[], meetingDocuments=[];
async function api(path, options={}) {
  const res=await fetch(`/api/${path}`,{credentials:"same-origin",headers:{"content-type":"application/json",...(options.headers||{})},...options});
  const data=await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(data.error||`Request failed (${res.status})`);
  return data;
}
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const admin=()=>me&&["super_admin","admin"].includes(me.role);
function showPage(name){
  ["dashboard","tasks","followups","contacts","meetings","departments","users","reports","notifications"].forEach(p=>$(p+"Page").classList.toggle("hidden",p!==name));
  $("pageTitle").textContent=name[0].toUpperCase()+name.slice(1);
  document.querySelectorAll("nav [data-page]").forEach(b=>b.classList.toggle("active",b.dataset.page===name));
  const fn={dashboard:loadTasks,tasks:loadTasks,followups:loadFollowups,departments:loadDepartments,contacts:loadContacts,meetings:loadMeetings,users:loadUsers,reports:loadReports,notifications:loadNotifications}[name];
  fn?.();
}
document.querySelectorAll("nav [data-page]").forEach(b=>b.addEventListener("click",()=>showPage(b.dataset.page)));
$("loginBtn").onclick=login; $("logoutBtn").onclick=logout;
$("newTaskBtn").onclick=()=>taskModal();
$("closeModal").onclick=()=>$("modal").classList.add("hidden");
$("addDeptBtn").onclick=departmentModal; $("addUserBtn").onclick=userModal; $("addContactBtn").onclick=()=>contactModal(); $("addMeetingBtn").onclick=meetingModal;
$("contactSearch").addEventListener("input",renderContacts);
async function login(){
  $("loginMsg").textContent="Signing in…";
  try{await api("login",{method:"POST",body:JSON.stringify({email:$("email").value,password:$("password").value})});await start();}
  catch(e){$("loginMsg").textContent=e.message;}
}
async function logout(){await api("logout",{method:"POST",body:"{}"});location.reload();}
async function start(){
  const r=await api("me");me=r.user;
  $("login").classList.add("hidden");$("app").classList.remove("hidden");
  $("userLabel").textContent=`${me.full_name_en} · ${me.role}`;
  if(!admin()){ $("addDeptBtn").classList.add("hidden");$("addUserBtn").classList.add("hidden");$("addContactBtn").classList.add("hidden"); }
  if(!admin() && !["department_head","supervisor"].includes(me.role)){ document.querySelector('nav [data-page="contacts"]').classList.add("hidden"); document.querySelector('nav [data-page="meetings"]').classList.add("hidden"); $("addMeetingBtn").classList.add("hidden"); }
  await Promise.all([loadDepartments(),loadUsers().catch(()=>{}),loadTasks(),loadContacts().catch(()=>{}),loadMeetings().catch(()=>{})]);
}
async function loadDepartments(){
  const r=await api("departments");departments=r.departments||[];
  $("departmentRows").innerHTML=departments.map(d=>`<p>${esc(d.name_en)} <span class="muted urdu">${esc(d.name_ur||"")}</span></p>`).join("")||"No departments yet.";
}
async function loadUsers(){
  try{const r=await api("users");users=r.users||[];}catch{users=[];}
  $("userRows").innerHTML=users.map(u=>`<tr><td>${esc(u.employee_code)}</td><td>${esc(u.full_name_en)}</td><td>${esc(u.email)}</td><td>${esc(u.role)}</td><td>${esc(departments.find(d=>d.id===u.department_id)?.name_en||"—")}</td></tr>`).join("")||`<tr><td colspan="5">No users / Access restricted</td></tr>`;
}
async function loadContacts(){
  const r=await api("contacts");contacts=r.contacts||[];
  renderContacts();
}
function renderContacts(){
  const q=($("contactSearch").value||"").trim().toLowerCase();
  const list=contacts.filter(c=>[c.full_name,c.designation,c.department_name,c.phone,c.whatsapp_number,c.email,c.location]
    .some(v=>String(v||"").toLowerCase().includes(q)));
  $("contactRows").innerHTML=list.map(c=>`<tr>
    <td>${esc(c.full_name)}</td><td>${esc(c.designation||"—")}</td><td>${esc(c.department_name||"—")}</td>
    <td>${esc(c.phone||"—")}</td><td>${esc(c.whatsapp_number||"—")}</td><td>${esc(c.email||"—")}</td>
    <td><span class="pill">${c.is_active?"Active / فعال":"Inactive / غیر فعال"}</span></td>
    <td>${admin()?`<button class="btn light" data-contact-edit="${esc(c.id)}">Edit / ترمیم</button>`:"—"}</td></tr>`).join("")||
    `<tr><td colspan="8">No contacts found / کوئی رابطہ موجود نہیں۔</td></tr>`;
  document.querySelectorAll("[data-contact-edit]").forEach(b=>b.onclick=()=>contactModal(b.dataset.contactEdit));
}
function contactModal(id=null){
  const c=id?contacts.find(x=>x.id===id):null;
  const deptOpts=departments.map(d=>`<option value="${esc(d.id)}" ${c?.department_id===d.id?"selected":""}>${esc(d.name_en)} ${esc(d.name_ur||"")}</option>`).join("");
  const userOpts=users.map(u=>`<option value="${esc(u.id)}" ${c?.linked_user_id===u.id?"selected":""}>${esc(u.full_name_en)}</option>`).join("");
  openModal(c?"Edit Contact / رابطہ ترمیم کریں":"Add Contact / نیا رابطہ",`
   <div class="grid">
    <div class="field full"><label>Name / نام *</label><input id="cName" required value="${esc(c?.full_name||"")}"></div>
    <div class="field"><label>Designation / عہدہ</label><input id="cDesignation" value="${esc(c?.designation||"")}"></div>
    <div class="field"><label>Department / شعبہ</label><select id="cDepartment"><option value="">— Select —</option>${deptOpts}</select></div>
    <div class="field"><label>Phone / فون</label><input id="cPhone" value="${esc(c?.phone||"")}" inputmode="tel"></div>
    <div class="field"><label>WhatsApp نمبر</label><input id="cWhatsapp" value="${esc(c?.whatsapp_number||"")}" inputmode="tel"></div>
    <div class="field"><label>Email</label><input id="cEmail" type="email" value="${esc(c?.email||"")}"></div>
    <div class="field"><label>Location / مقام</label><input id="cLocation" value="${esc(c?.location||"")}"></div>
    <div class="field"><label>Linked OMAS User / منسلک صارف</label><select id="cLinked"><option value="">No login account</option>${userOpts}</select></div>
    <div class="field full"><label>Note / نوٹ</label><textarea id="cNotes" rows="3">${esc(c?.notes||"")}</textarea></div>
    <div class="field full"><label><input id="cActive" type="checkbox" ${c?.is_active===false?"":"checked"} style="width:auto"> Active / فعال</label></div>
   </div><br><button class="btn" id="modalSubmit">Save Contact / محفوظ کریں</button>`,
   async()=>{try{
    const payload={id:c?.id,full_name:$("cName").value,designation:$("cDesignation").value,department_id:$("cDepartment").value||null,
      phone:$("cPhone").value,whatsapp_number:$("cWhatsapp").value,email:$("cEmail").value,location:$("cLocation").value,
      linked_user_id:$("cLinked").value||null,notes:$("cNotes").value,is_active:$("cActive").checked};
    await api(c?"contact":"contacts",{method:c?"PATCH":"POST",body:JSON.stringify(payload)});
    $("modal").classList.add("hidden");await loadContacts();
   }catch(e){$("modalMsg").textContent=e.message;}});
}
async function loadTasks(){
  try{
    const r=await api("tasks");tasks=r.tasks||[];
    const rows=tasks.map(t=>`<tr><td>${esc(t.task_code)}</td><td>${esc(t.title_en)}<div class="muted urdu">${esc(t.title_ur||"")}</div></td><td>${esc(t.department_name)}</td><td>${esc(t.assignee_name||"—")}</td><td>${esc(t.deadline||"—")}</td><td><span class="pill">${esc(t.status)}</span></td></tr>`).join("");
    $("recentRows").innerHTML=rows||`<tr><td colspan="6">No tasks yet.</td></tr>`;
    $("taskRows").innerHTML=tasks.map(t=>`<tr><td>${esc(t.task_code)}</td><td>${esc(t.title_en)}</td><td>${esc(t.assignee_name||"—")}</td><td>${esc(t.deadline||"—")}</td><td>${t.progress}%</td><td>${esc(t.status)}</td><td><button class="btn light" data-update="${t.id}">Update</button></td></tr>`).join("")||`<tr><td colspan="7">No tasks yet.</td></tr>`;
    document.querySelectorAll("[data-update]").forEach(b=>b.onclick=()=>updateTask(b.dataset.update));
    $("total").textContent=tasks.length;$("progress").textContent=tasks.filter(t=>t.status==="in_progress").length;
    $("pending").textContent=tasks.filter(t=>t.status==="pending").length;
    $("overdue").textContent=tasks.filter(t=>t.deadline&&new Date(t.deadline+"T23:59:59")<new Date()&&!["approved","cancelled"].includes(t.status)).length;
  }catch(e){$("recentRows").innerHTML=`<tr><td colspan="6">${esc(e.message)}</td></tr>`;}
}
function openModal(title,html,submit){
  $("modalTitle").textContent=title;$("modalContent").innerHTML=html;$("modalMsg").textContent="";
  $("modal").classList.remove("hidden");$("modalSubmit")?.addEventListener("click",submit);
}
function taskModal(){
  const deptOpts=departments.map(d=>`<option value="${d.id}">${esc(d.name_en)}</option>`).join("");
  const userOpts=users.map(u=>`<option value="${u.id}">${esc(u.full_name_en)} (${esc(u.role)})</option>`).join("");
  openModal("Create Task / نیا کام",`
  <div class="grid">
   <div class="field full"><label>Task title (English)</label><input id="fTitle" required></div>
   <div class="field full"><label>کام کا عنوان (اردو)</label><input id="fTitleUr" class="urdu"></div>
   <div class="field full"><label>Description / تفصیل</label><textarea id="fDesc" rows="3"></textarea></div>
   <div class="field"><label>Department</label><select id="fDept">${deptOpts}</select></div>
   <div class="field"><label>Assign to</label><select id="fAssignee"><option value="">Unassigned</option>${userOpts}</select></div>
   <div class="field"><label>Deadline</label><input id="fDeadline" type="date"></div>
   <div class="field"><label>Priority</label><select id="fPriority"><option>normal</option><option>low</option><option>high</option><option>urgent</option></select></div>
   <div class="field"><label>Approval by</label><select id="fApproval"><option>supervisor</option><option>department_head</option><option>admin</option></select></div>
   <div class="field"><label>Next follow-up</label><input id="fFollow" type="datetime-local"></div>
  </div><br><button class="btn" id="modalSubmit">Save Task</button>`,
  async()=>{try{
    await api("tasks",{method:"POST",body:JSON.stringify({title_en:$("fTitle").value,title_ur:$("fTitleUr").value,description:$("fDesc").value,department_id:$("fDept").value,assigned_to:$("fAssignee").value||null,deadline:$("fDeadline").value||null,priority:$("fPriority").value,approval_role:$("fApproval").value,next_followup_at:$("fFollow").value?new Date($("fFollow").value).toISOString():null})});
    $("modal").classList.add("hidden");await loadTasks();
  }catch(e){$("modalMsg").textContent=e.message;}});
}
function updateTask(id){
  const t=tasks.find(x=>x.id===id);if(!t)return;
  openModal("Update Task / پیش رفت",`<div class="field"><label>Status</label><select id="uStatus">${["pending","in_progress","submitted","changes_requested","approved","rejected","on_hold","cancelled"].map(s=>`<option ${s===t.status?"selected":""}>${s}</option>`).join("")}</select></div><br><div class="field"><label>Progress: <span id="pval">${t.progress}</span>%</label><input id="uProgress" type="range" min="0" max="100" value="${t.progress}"></div><br><div class="field"><label>Remarks</label><textarea id="uRemarks"></textarea></div><br><button class="btn" id="modalSubmit">Save Update</button>`,
  async()=>{try{await api("task",{method:"PATCH",body:JSON.stringify({id,status:$("uStatus").value,progress:Number($("uProgress").value),remarks:$("uRemarks").value})});$("modal").classList.add("hidden");await loadTasks();}catch(e){$("modalMsg").textContent=e.message;}});
  $("uProgress").oninput=()=> $("pval").textContent=$("uProgress").value;
}

async function loadMeetings(){
 const [m,a,d]=await Promise.all([api("meetings"),api("meeting-actions"),api("meeting-documents")]);meetings=m.meetings||[];meetingActions=a.actions||[];meetingDocuments=d.documents||[];renderMeetings();
}
function renderMeetings(){
 $("meetingRows").innerHTML=meetings.map(m=>`<tr><td>${esc(m.title)}</td><td>${esc(m.meeting_date?new Date(m.meeting_date).toLocaleString():"—")}</td><td>${esc(m.department_name||"—")}</td><td>${esc(m.status)}</td><td><button class="btn light" data-meeting-upload="${esc(m.id)}">Upload PDF</button> <button class="btn light" data-meeting-action="${esc(m.id)}">Add decision / فیصلہ درج کریں</button></td></tr>`).join("")||`<tr><td colspan="5">No meetings yet.</td></tr>`;
 document.querySelectorAll("[data-meeting-action]").forEach(b=>b.onclick=()=>meetingActionModal(b.dataset.meetingAction));
 document.querySelectorAll("[data-meeting-upload]").forEach(b=>b.onclick=()=>meetingUploadModal(b.dataset.meetingUpload));
 $("meetingDocumentRows").innerHTML=meetingDocuments.map(d=>`<tr><td>${esc(d.meeting_title)}</td><td>${esc(d.file_name)}</td><td>${(Number(d.file_size_bytes||0)/1024/1024).toFixed(2)} MB</td><td>${esc(d.processing_status)}</td><td><a href="/api/meeting-document?id=${encodeURIComponent(d.id)}" target="_blank" rel="noopener">Download PDF</a></td></tr>`).join("")||`<tr><td colspan="5">No PDFs uploaded yet.</td></tr>`;
 $("meetingActionRows").innerHTML=meetingActions.map(a=>`<tr><td>${esc(a.meeting_title)}</td><td>${esc(a.task_title)}</td><td>${esc(a.responsible_name||"—")}</td><td>${esc(a.contact_name||"—")}</td><td>${esc(a.deadline||"—")}</td><td>${esc(a.review_status)}</td><td>${a.review_status==="pending"&&(admin()||["department_head","supervisor"].includes(me.role))?`<button class="btn light" data-action-approve="${esc(a.id)}">Approve & create task</button> <button class="btn danger" data-action-reject="${esc(a.id)}">Reject</button>`:"—"}</td></tr>`).join("")||`<tr><td colspan="7">No decisions awaiting review.</td></tr>`;
 document.querySelectorAll("[data-action-approve]").forEach(b=>b.onclick=()=>reviewMeetingAction(b.dataset.actionApprove,"approved"));
 document.querySelectorAll("[data-action-reject]").forEach(b=>b.onclick=()=>reviewMeetingAction(b.dataset.actionReject,"rejected"));
}
function meetingModal(){
 const opts=departments.map(d=>`<option value="${esc(d.id)}">${esc(d.name_en)}</option>`).join("");
 openModal("New Meeting / نئی میٹنگ",`<div class="grid"><div class="field full"><label>Meeting title / عنوان *</label><input id="mTitle"></div><div class="field"><label>Date & time / تاریخ</label><input id="mDate" type="datetime-local"></div><div class="field"><label>Department / شعبہ</label><select id="mDept"><option value="">Select department</option>${opts}</select></div><div class="field full"><label>Venue / مقام</label><input id="mVenue"></div><div class="field full"><label>Minutes / کارروائی یا خلاصہ</label><textarea id="mMinutes" rows="5"></textarea></div></div><p class="notice">فی الحال میٹنگ کا متن دستی طور پر درج کریں۔ PDF اپلوڈ اور OCR محفوظ فائل اسٹوریج منتخب کرنے کے بعد اگلے مرحلے میں شامل ہوں گے۔</p><br><button class="btn" id="modalSubmit">Save Meeting</button>`,
 async()=>{try{await api("meetings",{method:"POST",body:JSON.stringify({title:$("mTitle").value,meeting_date:$("mDate").value?new Date($("mDate").value).toISOString():null,department_id:$("mDept").value||null,venue:$("mVenue").value,minutes:$("mMinutes").value})});$("modal").classList.add("hidden");await loadMeetings();}catch(e){$("modalMsg").textContent=e.message;}});
}

function meetingUploadModal(meetingId){
 openModal("Upload Meeting PDF / میٹنگ کی PDF",`<div class="field"><label>Select PDF (maximum 4 MB)</label><input id="meetingPdf" type="file" accept="application/pdf,.pdf"></div><p class="notice">PDF نجی Netlify Blobs اسٹوریج میں محفوظ ہوگی۔ فی الحال PDF سے متن خودکار طور پر نہیں نکالا جائے گا۔</p><br><button class="btn" id="modalSubmit">Upload PDF</button>`,
 async()=>{const file=$("meetingPdf").files[0];if(!file){$("modalMsg").textContent="Please select a PDF.";return;}if(file.size>4*1024*1024){$("modalMsg").textContent="PDF must be smaller than 4 MB.";return;}const fd=new FormData();fd.append("meeting_id",meetingId);fd.append("file",file);$("modalMsg").textContent="Uploading…";try{const res=await fetch("/api/meeting-document-upload",{method:"POST",credentials:"same-origin",body:fd});const data=await res.json().catch(()=>({}));if(!res.ok)throw new Error(data.error||`Upload failed (${res.status})`);$("modal").classList.add("hidden");await loadMeetings();}catch(e){$("modalMsg").textContent=e.message;}});
}

function meetingActionModal(meetingId){
 const opts=contacts.filter(c=>c.is_active).map(c=>`<option value="${esc(c.id)}">${esc(c.full_name)} — ${esc(c.designation||"")}</option>`).join("");
 openModal("Meeting Decision / فیصلہ یا ذمہ داری",`<div class="grid"><div class="field full"><label>Decision / کام کی تفصیل *</label><textarea id="maTitle" rows="3"></textarea></div><div class="field"><label>Responsible person / ذمہ دار فرد</label><input id="maResponsible"></div><div class="field"><label>Contact Directory match / رابطہ منتخب کریں</label><select id="maContact"><option value="">Not linked</option>${opts}</select></div><div class="field"><label>Deadline / آخری تاریخ</label><input id="maDeadline" type="date"></div></div><p class="notice">یہ فیصلہ پہلے Pending رہے گا۔ منظوری کے بعد ہی ٹاسک بنایا جائے گا۔</p><br><button class="btn" id="modalSubmit">Save for review</button>`,
 async()=>{try{await api("meeting-actions",{method:"POST",body:JSON.stringify({meeting_id:meetingId,task_title:$("maTitle").value,responsible_name:$("maResponsible").value,contact_id:$("maContact").value||null,deadline:$("maDeadline").value||null})});$("modal").classList.add("hidden");await loadMeetings();}catch(e){$("modalMsg").textContent=e.message;}});
}
async function reviewMeetingAction(id,status){
 if(status==="approved"&&!confirm("منظوری کے بعد اس فیصلے کا نیا ٹاسک بن جائے گا۔ کیا آپ منظوری دیتے ہیں؟"))return;
 try{await api("meeting-action",{method:"PATCH",body:JSON.stringify({id,status})});await loadMeetings();await loadTasks();}catch(e){alert(e.message);}
}

async function loadFollowups(){
  const r=await api("followups");$("followupRows").innerHTML=(r.followups||[]).map(f=>`<tr><td>${esc(f.task_code)} · ${esc(f.title_en)}</td><td>${esc(f.responsible_user_id)}</td><td>${esc(new Date(f.followup_at).toLocaleString())}</td><td>${esc(f.outcome||"Pending")}</td></tr>`).join("")||`<tr><td colspan="4">No follow-ups.</td></tr>`;
}
function departmentModal(){
  openModal("Add Department",`<div class="field"><label>Name English</label><input id="dName"></div><br><div class="field"><label>نام اردو</label><input id="dUr" class="urdu"></div><br><button class="btn" id="modalSubmit">Save</button>`,
  async()=>{try{await api("departments",{method:"POST",body:JSON.stringify({name_en:$("dName").value,name_ur:$("dUr").value})});$("modal").classList.add("hidden");await loadDepartments();}catch(e){$("modalMsg").textContent=e.message;}});
}
function userModal(){
  const opts=departments.map(d=>`<option value="${d.id}">${esc(d.name_en)}</option>`).join("");
  openModal("Add User",`<div class="grid">
  <div class="field"><label>Employee Code</label><input id="eCode"></div><div class="field"><label>Full Name</label><input id="eName"></div>
  <div class="field"><label>اردو نام</label><input id="eUr" class="urdu"></div><div class="field"><label>Email</label><input id="eEmail" type="email"></div>
  <div class="field"><label>Phone</label><input id="ePhone"></div><div class="field"><label>Temporary Password</label><input id="ePass" type="password"></div>
  <div class="field"><label>Role</label><select id="eRole"><option>member</option><option>supervisor</option><option>department_head</option><option>admin</option></select></div>
  <div class="field"><label>Department</label><select id="eDept">${opts}</select></div>
  </div><br><button class="btn" id="modalSubmit">Create User</button>`,
  async()=>{try{await api("users",{method:"POST",body:JSON.stringify({employee_code:$("eCode").value,full_name_en:$("eName").value,full_name_ur:$("eUr").value,email:$("eEmail").value,phone:$("ePhone").value,password:$("ePass").value,role:$("eRole").value,department_id:$("eDept").value})});$("modal").classList.add("hidden");await loadUsers();}catch(e){$("modalMsg").textContent=e.message;}});
}
async function loadReports(){
  const r=await api("reports");$("reportRows").innerHTML=(r.reports||[]).map(x=>`<tr><td>${esc(x.name_en)}</td><td>${x.total}</td><td>${x.completed}</td><td>${x.overdue}</td><td>${x.avg_progress}%</td></tr>`).join("")||`<tr><td colspan="5">No report data.</td></tr>`;
}
async function loadNotifications(){
  const r=await api("notifications");$("notificationRows").innerHTML=(r.notifications||[]).map(n=>`<div class="panel"><b>${esc(n.title_en)}</b><p>${esc(n.body_en)}</p><small>${esc(n.status)} · ${esc(new Date(n.created_at).toLocaleString())}</small></div>`).join("")||"No notifications.";
}
(async()=>{try{await start();}catch{} })();
