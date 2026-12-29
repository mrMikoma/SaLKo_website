import { auth } from "@/auth";
import { hasPermission } from "@/utilities/roles";
import { isBillingEnabled } from "@/utilities/features";
import { getMyInvoice } from "@/utilities/invoiceData";
import { invoicePdfResponse } from "@/utilities/invoicePdfResponse";

/** A member's own invoice as a PDF */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isBillingEnabled()) {
    return new Response("Not found", { status: 404 });
  }
  const session = await auth();
  if (!session?.user?.id || !hasPermission(session.user.roles, "VIEW_OWN_BILLING")) {
    return new Response("Forbidden", { status: 403 });
  }
  const id = Number((await params).id);
  return invoicePdfResponse(Number.isInteger(id) ? await getMyInvoice(session.user.id, id) : null);
}
