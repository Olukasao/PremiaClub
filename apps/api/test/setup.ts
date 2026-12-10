import { resolve } from "node:path";
process.loadEnvFile(resolve(__dirname, "../../../.env.local"));
process.env.APP_ENV = "test"; // banco premiaclub_test
