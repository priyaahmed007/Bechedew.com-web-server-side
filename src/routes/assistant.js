import { Router } from "express";
import { ApiError } from "../utils/ApiError.js";

const router = Router();
const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
// Tried in order when the preferred model is unavailable (429/503/timeouts)
const fallbackModels = [model, "gemini-3.5-flash-lite", "gemini-flash-lite-latest"].filter((name, i, all) => all.indexOf(name) === i);
const skip = new Set(["the", "and", "for", "with", "need", "want", "under", "below", "used", "find", "looking", "have", "any", "can", "you", "from", "that", "this", "please", "show", "bdt", "taka"]);
const hits = new Map();

const rules = `You are Bechedaw Assistant for Bechedaw.com, a marketplace for pre-owned goods in Bangladesh.
Rules:
- Recommend products ONLY from the LISTINGS below. Never invent listings, prices or availability. If nothing fits, say so and suggest a category or another search.
- Write each recommendation as: title, price in BDT, condition, location, and the link /listings/<id>.
- Keep answers short and friendly. Answer in the language the user writes in.
About the platform:
- Buyers register, click Buy Now, enter delivery details and pay online with SSLCommerz. The seller ships the item, then the buyer marks it delivered and can leave a review.
- Sellers choose "I want to Sell" or apply on the Become a Seller page with business details and a document. An admin approves sellers, and also approves every new or edited listing.
- Conditions: new, like-new, used, refurbished. Prices are in BDT.
- Payments are checked on the server. For refunds or problems, contact support@bechedaw.com.`;

router.post("/", async (req, res) => {
  // At most 20 messages per IP every 10 minutes
  const now = Date.now();
  const recent = (hits.get(req.ip) ?? []).filter((time) => now - time < 600000);
  if (recent.length >= 20) throw new ApiError(429, "Too many messages. Please wait a few minutes.");
  hits.set(req.ip, [...recent, now]);

  const { messages } = req.body ?? {};
  const last = messages?.at(-1);
  if (!Array.isArray(messages) || last?.role !== "user" || !String(last.text ?? "").trim()) throw new ApiError(400, "Write a message first");
  const question = String(last.text).slice(0, 500);

  // Only public listing facts are sent to the AI
  const words = question.toLowerCase().match(/[a-z0-9]{3,}/g)?.filter((word) => !skip.has(word) && !/^\d+$/.test(word)) ?? [];
  const budget = Number(question.replace(/,/g, "").match(/(?:under|below|within|max)\s*(\d+)/i)?.[1]);
  const match = { status: { $in: ["approved", "active"] } };
  if (words.length) match.$or = words.flatMap((word) => [{ title: { $regex: word, $options: "i" } }, { description: { $regex: word, $options: "i" } }, { location: { $regex: word, $options: "i" } }]);
  if (budget) match.price = { $lte: budget };

  const listings = await req.db.collection("listings").aggregate([
    { $match: match }, { $sort: { isFeatured: -1, createdAt: -1 } }, { $limit: 8 },
    { $lookup: { from: "categories", localField: "categoryId", foreignField: "_id", as: "category" } },
    { $project: { _id: 0, id: { $toString: "$_id" }, title: 1, price: 1, condition: 1, location: 1, category: { $first: "$category.name" } } },
  ]).toArray();

  const payload = {
    systemInstruction: { parts: [{ text: `${rules}\n\nLISTINGS (matching the latest message, may be empty):\n${JSON.stringify(listings)}` }] },
    contents: messages.slice(-6).map((item) => ({ role: item.role === "user" ? "user" : "model", parts: [{ text: String(item.text).slice(0, 500) }] })),
  };

  // Gemini occasionally returns 429/503 ("high demand") or hangs, so retry and fall back
  const retryable = new Set([429, 503, 504]);
  let lastFailure = "no attempt made";
  let reply;
  outer: for (const name of fallbackModels) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${name}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(30000),
        });
        if (response.ok) {
          reply = (await response.json()).candidates?.[0]?.content?.parts?.map((part) => part.text).join("");
          if (reply) break outer;
          lastFailure = `${name} returned an empty reply`;
        } else {
          const detail = await response.text().catch(() => "");
          lastFailure = `${name} responded ${response.status}: ${detail.slice(0, 300)}`;
          if (!retryable.has(response.status)) break; // not worth retrying this model
        }
      } catch (error) {
        lastFailure = `${name} failed: ${error.name === "TimeoutError" ? "request timed out" : error.message}`;
      }
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  if (!reply) {
    console.error(`[assistant] Gemini request failed -> ${lastFailure}`);
    throw new ApiError(502, "The assistant is busy right now. Please try again.");
  }
  res.json({ success: true, reply });
});

export default router;
