import type { NextConfig } from "next";

const config: NextConfig = {
  // Fetchers and the score engine run in Node route handlers; nothing customer-related is cached.
  poweredByHeader: false,
};

export default config;
