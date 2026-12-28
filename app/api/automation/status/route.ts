import { cleanWhatsAppPhone } from "@/lib/whatsapp";

export function GET() {
  const phone=cleanWhatsAppPhone(process.env.WHATSAPP_REPORT_PHONE || process.env.NEXT_PUBLIC_REPORT_PHONE || "");
  const credentials=!!(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID &&
    process.env.WHATSAPP_GRAPH_VERSION && process.env.SUPABASE_SERVICE_ROLE_KEY &&
    process.env.AUTOMATION_START_DATE && (process.env.CRON_SECRET?.length||0)>=32 && phone.length>=8);
  return Response.json({enabled:process.env.AUTOMATION_ENABLED==="true" && credentials,credentials,
    schedule:"22:00 Asia/Kolkata",recipient:phone?"•••• "+phone.slice(-4):null},
    {headers:{"Cache-Control":"no-store"}});
}
