import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

export function notFound(req, res, next) {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

export function errorHandler(error, req, res, next) {
  const status = error.status || 500;
  if (status >= 500) console.error(error);

  // Hide internal error details in production
  const message =
    status >= 500 && env.nodeEnv === "production"
      ? "Something went wrong. Please try again."
      : error.message;

  res.status(status).json({ success: false, message });
}