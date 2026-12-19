require("dotenv").config();
const express = require("express");
const cors = require("cors");

function resolveExport(mod, key) {
  if (typeof mod === "function") return mod;
  if (mod && typeof mod[key] === "function") return mod[key];
  if (mod?.default && typeof mod.default === "function") return mod.default;
  if (mod?.default && typeof mod.default[key] === "function") return mod.default[key];
  return null;
}

const dbMod = require("./config/db");
const connectDB = resolveExport(dbMod, "connectDB");

const apiRoutesMod = require("./routes/apiRoutes");
const apiRoutes = resolveExport(apiRoutesMod, "apiRoutes");

const errMod = require("./middleware/errorMiddleware");
const errorHandler = resolveExport(errMod, "errorHandler");

if (!connectDB) {
  throw new TypeError(`Invalid db export: ${typeof dbMod} (${Object.keys(dbMod || {}).join(",")})`);
}
if (!apiRoutes) {
  throw new TypeError(
    `Invalid apiRoutes export: ${typeof apiRoutesMod} (${Object.keys(apiRoutesMod || {}).join(",")})`
  );
}
if (!errorHandler) {
  throw new TypeError(
    `Invalid errorHandler export: ${typeof errMod} (${Object.keys(errMod || {}).join(",")})`
  );
}

const app = express();
app.use(cors());
app.use(express.json());

app.get("/health", (req, res) => {
  res.json({ status: "OK", service: "Campus Engine API" });
});

// Ensure MongoDB is connected before handling API requests (cached across warm Vercel invocations)
app.use("/api", async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    next(err);
  }
});

app.use("/api", apiRoutes);

// Centralized Error Middleware
app.use(errorHandler);

const PORT = process.env.PORT || 5050;

async function start() {
  try {
    await connectDB();
    app.listen(PORT, () => {
      console.log(`Campus Engine Server running on http://localhost:${PORT}`);
    });
  } catch {
    process.exit(1);
  }
}

// Start HTTP listener when run directly (local dev), export app for Vercel Functions
if (require.main === module) {
  start();
}

module.exports = app;
