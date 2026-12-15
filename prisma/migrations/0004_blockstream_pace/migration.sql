-- The first default was above the limits that Blockstream publishes. A pace chosen in Settings is kept.
UPDATE "Provider" SET "minIntervalMs" = 5500, "dailyQuota" = 15000 WHERE "key" = 'blockstream' AND "minIntervalMs" = 1200 AND "dailyQuota" = 20000;
