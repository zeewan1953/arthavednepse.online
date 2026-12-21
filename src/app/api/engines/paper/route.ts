import { readEnginePaper } from "@/lib/engines/paper";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET() {
  return Response.json(await readEnginePaper(),{headers:{"Cache-Control":"no-store"}});
}

