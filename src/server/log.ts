import pino from "pino";
export const log = pino({ level: process.env.LOG_LEVEL || "info", base: undefined, redact: ["password", "*.password", "token", "*.token"] });
