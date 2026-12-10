import ObsView from "./obs-view";

export default async function ObsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const localId = typeof params.local === "string" ? params.local : "";
  const roomId = typeof params.room === "string" ? params.room : "";
  const token = typeof params.token === "string" ? params.token : "";
  return <ObsView localId={localId} roomId={roomId} token={token} />;
}
