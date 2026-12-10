
import { Suspense } from "react";
import BusDetailsClient from "./BusDetailsClient";

type BusDetailsPageProps = {
  params: Promise<{
    busId: string;
  }>;
};

function BusLoading() {
  return (
    <main className="min-h-screen bg-slate-50 p-6">
      <div className="mx-auto max-w-4xl rounded-2xl bg-white p-6 shadow-sm">
        <p className="text-slate-600">
          Loading bus details...
        </p>
      </div>
    </main>
  );
}

async function BusDetailsContent({
  params,
}: BusDetailsPageProps) {
  const { busId } = await params;

  return <BusDetailsClient busId={decodeURIComponent(busId)} />;
}

export default function BusDetailsPage({
  params,
}: BusDetailsPageProps) {
  return (
    <Suspense fallback={<BusLoading />}>
      <BusDetailsContent params={params} />
    </Suspense>
  );
}
