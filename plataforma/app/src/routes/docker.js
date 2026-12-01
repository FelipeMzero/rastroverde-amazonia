const express = require("express");
const {
  getDockerOverview,
  getContainerLogs,
  restartContainer,
} = require("../docker");
const { requireRole } = require("../auth");

const router = express.Router();

router.get("/status", async (req, res, next) => {
  try {
    const data = await getDockerOverview();
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get("/containers/:name/logs", async (req, res, next) => {
  try {
    const logs = await getContainerLogs(req.params.name, req.query.tail);
    res.json(logs);
  } catch (err) {
    next(err);
  }
});

router.post("/containers/:name/restart", requireRole("admin"), async (req, res, next) => {
  try {
    const result = await restartContainer(req.params.name);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
