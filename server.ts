import dotenv from "dotenv";
dotenv.config();

import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import swaggerUi from "swagger-ui-express";
import swaggerDocument from "./swagger.json";
import { webhookRouter } from "./src/bot/webhook";
import { startWorker } from "./src/bot/queue";
import { loadStudents, loadWhitelist } from "./src/bot/sheets";
import { testRedisConnection, setStudentsCache, setWhitelistCache, getRedisClient } from "./src/bot/redis";
import logger from "./src/utils/logger";
import requestLogger from "./src/middleware/requestLogger";
import { checkAllServices, checkAiApiDeep } from "./src/utils/healthCheck";

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Parse JSON bodies (for WAHA Webhooks)
  app.use(express.json());

  // Request logging middleware
  app.use(requestLogger);

  // Register Webhook routes
  app.use("/api/webhook", webhookRouter);

  // Swagger Documentation
  app.use("/docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument, {
    customCss: ".swagger-ui .topbar { display: none }",
    customSiteTitle: "SchoolFee WA Bot API Documentation"
  }));

  // Status API
  app.get("/api/status", (req, res) => {
    res.json({
      status: "ok",
      redis_configured: !!process.env.REDIS_URL,
      waha_configured: !!process.env.WAHA_API_URL,
      ai_configured: !!process.env.AI_API_KEY,
    });
  });

  // Deep AI check (real 1-token completion, result cached 10 minutes).
  // Kept off /api/health so per-minute monitoring never burns tokens.
  app.get("/api/health/ai", async (req, res) => {
    try {
      const result = await checkAiApiDeep();
      const statusCode = result.status === 'ok' ? 200 : 503;
      res.status(statusCode).json({ ...result, timestamp: new Date().toISOString() });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

  // Health Check API
  app.get("/api/health", async (req, res) => {
    try {
      const report = await checkAllServices();
      const statusCode = report.status === 'ok' ? 200 : 503;
      res.status(statusCode).json(report);
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

  // Refresh students API
  app.post("/api/refresh/students", async (req, res) => {
    try {
      const students = await loadStudents();
      await setStudentsCache(students);
      res.json({ success: true, count: students.length });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Refresh DaftarGuru API
  app.post("/api/refresh/daftarguru", async (req, res) => {
    try {
      const whitelist = await loadWhitelist();
      await setWhitelistCache(whitelist);
      res.json({ success: true, count: whitelist.length });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Refresh session API
  app.post("/api/refresh/session", async (req, res) => {
    try {
      const client = getRedisClient();
      if (!client) {
        return res.status(500).json({ success: false, error: "Redis not connected" });
      }
      const keys = await client.keys('session:*');
      if (keys.length > 0) {
        await client.del(...keys);
      }
      res.json({ success: true, deleted: keys.length });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Test Redis connection before starting worker
  try {
    const isRedisReady = await testRedisConnection();
    if (isRedisReady) {
      startWorker();
      logger.info("Background worker started (Redis is configured and ready).");

      // Load students from Google Sheets to Redis cache
      const students = await loadStudents();
      await setStudentsCache(students);
      logger.info({ count: students.length }, "Students loaded to cache.");

      // Load whitelist from Google Sheets to Redis cache
      const whitelist = await loadWhitelist();
      await setWhitelistCache(whitelist);
      logger.info({ count: whitelist.length }, "Whitelist loaded to cache.");
    } else {
      logger.warn("Redis connection test failed. Background worker will not start.");
    }
  } catch (error) {
    logger.warn({ error }, "Failed to start background worker.");
  }

  // Vite middleware for frontend development.
  // SECURITY: Vite dev middleware must never be exposed by default.
  // It is only enabled with an explicit opt-in for local development
  // (ENABLE_VITE_DEV=true); deployed servers serve the built dist/
  // even when NODE_ENV is unset. A publicly reachable Vite dev
  // server was exploited for RCE on the development server.
  if (process.env.ENABLE_VITE_DEV === "true" && process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, fs: { strict: true } },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0" as any, () => {
    logger.info({ port: PORT }, `Server running on port ${PORT}`);
  });
}

startServer();
