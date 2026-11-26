import nextConfig from "eslint-config-next";

const config = [...nextConfig, { ignores: [".next/**", "node_modules/**", "scripts/**", "bitboard/**"] }];

export default config;
