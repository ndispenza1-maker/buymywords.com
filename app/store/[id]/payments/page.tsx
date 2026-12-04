import { getAuthUser } from "@/lib/auth";
import { getSQL } from "@/lib/db";
import { redirect, notFound } from "next/navigation";
import NavBar from "@/components/NavBar";
import ConnectPanel from "@/components/ConnectPanel";

export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PaymentsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const user = await getAuthUser();
  if (!user) redirect("/login");

  if (!UUID_RE.test(id)) notFound();

  const sql = getSQL();
  // `id` is the user id in the store URL, but accept a store id too.
  const stores = await sql`
    SELECT id, user_id, store_name
    FROM stores
    WHERE user_id = ${id} OR id = ${id}
    LIMIT 1
  `;

  if (!stores[0]) notFound();
  const store = stores[0];

  if (store.user_id !== user.id) {
    redirect(`/store/${store.user_id}`);
  }

  return (
    <>
      <NavBar
        user={{
          id: user.id,
          display_name: user.display_name,
          avatar_url: user.avatar_url,
          bio: user.bio,
          store_name: user.store_name,
          store_id: user.store_id,
          profile_complete: user.profile_complete,
        }}
      />
      <ConnectPanel
        storeId={store.id as string}
        storeName={store.store_name as string}
        storePath={`/store/${store.user_id}`}
      />
    </>
  );
}
