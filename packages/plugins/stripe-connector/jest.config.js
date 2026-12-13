module.exports = {
  testEnvironment: "node",
  transform: {
    "^.+\\.ts$": [
      "ts-jest",
      {
        tsconfig: {
          module: "commonjs",
          esModuleInterop: true,
          strict: false,
          baseUrl: ".",
          paths: { "@fox-mall/types": ["../../types/src/index.ts"] },
        },
      },
    ],
  },
  testMatch: ["**/__tests__/**/*.spec.ts"],
  moduleNameMapper: {
    "^@fox-mall/types$": "<rootDir>/../../types/src/index.ts",
    "^@fox-mall/core/workflows/payout/utils/(.*)$": "<rootDir>/../../core/src/workflows/payout/utils/$1.ts",
  },
}
