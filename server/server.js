require("dotenv").config();
const express = require("express");
const cors = require("cors");
const dbMod = require("./config/db");
const connectDB =
  typeof dbMod === "function" ? dbMod : dbMod.connectDB || dbMod.default?.connectDB || dbMod.default;
const apiRoutesMod = require("./routes/apiRoutes");
const apiRoutes =
  typeof apiRoutesMod === "function"
    ? apiRoutesMod
    : apiRoutesMod.apiRoutes || apiRoutesMod.default?.apiRoutes || apiRoutesMod.default;
const errMod = require("./middleware/errorMiddleware");
const errorHandler =
  typeof errMod === "function"
    ? errMod
    : errMod.errorHandler || errMod.default?.errorHandler || errMod.default;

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
