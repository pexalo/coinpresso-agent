import { notFound } from "next/navigation";
import { getClient, hasModule } from "@/lib/clients";
import { applyAppSettings } from "@/lib/leads/runtime";
import { LeadStatus } from "@/components/leads/LeadUi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Lead Generator — Coinpresso's own sales pipeline, not a campaign's. */
export default async function LeadGenLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ ref: string }>;
}) {
  const { ref } = await params;
  const client = getClient(ref);
  if (!client || !hasModule(client, "lead-gen")) notFound();
  applyAppSettings();
  return (
    <div className="pt-2">
      <LeadStatus base={`/client/${ref}/lead-gen`} />
      {children}
    </div>
  );
}
