import { z } from "zod";
import { checkedLocalSnapshot, isLocalTacticalHost } from "@/lib/coaching/local-tactical-workspace";
import { guideReferenceSchema } from "@/lib/documents/contracts";
import { documentOptionsSchema } from "@/lib/documents/design-contracts";
import { createGuidePdf } from "@/lib/server/guide-pdf";
import { errorResponse, readBoundedJson } from "@/lib/server/persistence-http";

const requestSchema = z.strictObject({ snapshot: z.unknown(), reference: guideReferenceSchema, options: documentOptionsSchema });

/** Use the shared composer for isolated records without calling the private document writer. */
export async function POST(request: Request) {
  if (process.env.NODE_ENV !== "development" || process.env.FOOTBALL_ENABLE_C7H_LOCAL !== "1") return new Response(null, { status: 404 });
  const origin = URL.parse(request.headers.get("origin") ?? "");
  if (!origin || origin.protocol !== "http:" || !isLocalTacticalHost(origin.hostname)
    || request.headers.get("origin") !== origin.origin || request.headers.get("host") !== origin.host
    || !isLocalTacticalHost(new URL(request.url).hostname)) return new Response(null, { status: 404 });
  try {
    const { snapshot, reference, options } = requestSchema.parse(await readBoundedJson(request));
    const pdf = await createGuidePdf(checkedLocalSnapshot(snapshot).bundle, reference, options);
    return new Response(Buffer.from(pdf.bytes), { headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${pdf.filename}"` } });
  } catch (error) { return errorResponse(error); }
}
