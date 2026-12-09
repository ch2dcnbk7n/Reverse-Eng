import { getStore } from "@netlify/blobs";
import { createHandler } from "../../server/handler.js";

// Open the store on every request: it carries a short-lived access token.
export default async (req) => createHandler(getStore({ name: "supremacy-rivals-games", consistency: "strong" }))(req);

export const config = {
  path: "/api/*",
};
