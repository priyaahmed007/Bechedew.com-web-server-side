import { createRemoteJWKSet, jwtVerify } from "jose";
import { ObjectId } from "mongodb";
import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

const jwks = createRemoteJWKSet(new URL(`${env.clientUrl}/api/auth/jwks`));

export const requireRole = (...roles) => async (req, res, next) => {
  const token = req.headers.authorization?.replace("Bearer ", "");
  if (!token) throw new ApiError(401, "Please log in");

  let payload;
  try {
    ({ payload } = await jwtVerify(token, jwks, { issuer: env.clientUrl, audience: env.clientUrl }));
  } catch {
    throw new ApiError(401, "Your session expired. Log in again.");
  }

  // Read the user again so bans and approvals apply at once
  const user = await req.db.collection("users").findOne({ _id: new ObjectId(payload.sub) });
  if (!user || user.isBanned || !roles.includes(user.role)) throw new ApiError(403, "You are not allowed to do this");
  // Seller-only routes need an approved seller (pending sellers can still buy)
  if (roles.length === 1 && roles[0] === "seller" && (user.sellerStatus !== "approved" || user.isSuspended)) {
    throw new ApiError(403, "Your seller account is not approved yet");
  }
  req.user = user;
  next();
};
