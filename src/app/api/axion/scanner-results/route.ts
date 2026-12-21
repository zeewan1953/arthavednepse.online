import report from "@/lib/scanner2/validation-snapshot.json";
export const runtime="nodejs";
export function GET() {
  return Response.json(report,{headers:{"Cache-Control":"public, max-age=60"}});
}
