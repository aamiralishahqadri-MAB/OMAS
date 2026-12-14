import pg from "pg";
import { getConnectionString } from "@netlify/database";

const { Pool } = pg;
let pool;
const db = () => pool ||= new Pool({ connectionString:getConnectionString(), max:2, ssl:{rejectUnauthorized:false} });

export default async () => {
  const client = db();
  // Reminders due in the next 24 hours; avoid duplicate in-app notices for the same task/day.
  const { rows } = await client.query(`
    select t.id,t.task_code,t.title_en,t.title_ur,t.deadline,t.assigned_to,u.email,u.phone
    from tasks t join users u on u.id=t.assigned_to
    where t.assigned_to is not null and t.status not in ('approved','cancelled','rejected')
      and t.deadline between current_date and current_date + interval '1 day'
  `);
  for (const t of rows) {
    const { rowCount } = await client.query(`
      select 1 from notifications
      where user_id=$1 and task_id=$2 and channel='inapp'
        and created_at::date=current_date and title_en='Task deadline reminder'
    `,[t.assigned_to,t.id]);
    if (!rowCount) {
      await client.query(`
        insert into notifications(user_id,task_id,title_en,title_ur,body_en,body_ur,channel)
        values($1,$2,'Task deadline reminder','کام کی آخری تاریخ قریب ہے',$3,$4,'inapp')
      `,[t.assigned_to,t.id,`${t.task_code}: ${t.title_en} is due on ${t.deadline}.`,
        `${t.task_code}: اس کام کی آخری تاریخ ${t.deadline} ہے۔`]);
    }
  }
  // Also notify responsible users about follow-up appointments due in the next 24 hours.
  const { rows: dueFollowups } = await client.query(`
    select f.id,f.task_id,f.responsible_user_id,f.followup_at,t.task_code,t.title_en
    from followups f join tasks t on t.id=f.task_id
    where f.completed_at is null
      and f.followup_at between now() and now() + interval '24 hours'
  `);
  for (const f of dueFollowups) {
    const { rowCount } = await client.query(`
      select 1 from notifications
      where user_id=$1 and task_id=$2 and channel='inapp'
        and created_at::date=current_date and title_en='Follow-up reminder'
        and body_en like $3
    `,[f.responsible_user_id,f.task_id,`%${f.id}%`]);
    if (!rowCount) {
      await client.query(`
        insert into notifications(user_id,task_id,title_en,title_ur,body_en,body_ur,channel)
        values($1,$2,'Follow-up reminder','فالو اَپ کی یاددہانی',$3,$4,'inapp')
      `,[f.responsible_user_id,f.task_id,
        `Follow-up for ${f.task_code} — ${f.title_en} (reference ${f.id}) is due ${f.followup_at}.`,
        `${f.task_code} کے کام کا فالو اَپ مقررہ وقت پر کرنا ہے۔`]);
    }
  }

  // Optional email delivery through Resend. Configure RESEND_API_KEY and REMINDER_FROM.
  if (process.env.RESEND_API_KEY && process.env.REMINDER_FROM) {
    const { rows: queued } = await client.query(`
      select n.id,n.title_en,n.body_en,u.email from notifications n
      join users u on u.id=n.user_id
      where n.channel='email' and n.status='queued' and n.scheduled_at<=now()
      limit 50
    `);
    for (const n of queued) {
      try {
        const res = await fetch("https://api.resend.com/emails",{
          method:"POST",headers:{"Authorization":`Bearer ${process.env.RESEND_API_KEY}`,"Content-Type":"application/json"},
          body:JSON.stringify({from:process.env.REMINDER_FROM,to:[n.email],subject:n.title_en,text:n.body_en})
        });
        if (!res.ok) throw new Error(await res.text());
        await client.query("update notifications set status='sent',sent_at=now() where id=$1",[n.id]);
      } catch(e) {
        await client.query("update notifications set status='failed',error_message=$2 where id=$1",[n.id,String(e).slice(0,500)]);
      }
    }
  }
  // WhatsApp Cloud API requires approved templates and verified sender configuration.
  // It is deliberately not auto-sent until the owner adds a compliant template workflow.
  return new Response(JSON.stringify({ok:true,deadline_tasks_checked:rows.length,followups_checked:dueFollowups.length}),{headers:{"content-type":"application/json"}});
};

export const config = { schedule: "0 4 * * *" }; // 04:00 UTC daily; adjust to desired Pakistan time.
