import { z } from "zod";
import { ApiError, route } from "@/server/api";
import { viewAddress } from "@/server/tracer/view";

export const GET = route(async ({ req, params }) => {
  const v = await viewAddress(params.id, z.string().min(1).max(120).parse(req.nextUrl.searchParams.get("address")));
  if (!v) throw new ApiError(404, "NOT_FOUND", "This investigation does not exist.");
  return v;
});
