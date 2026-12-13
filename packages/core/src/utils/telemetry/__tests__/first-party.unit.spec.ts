import { providerIdLabel, splitFirstParty } from "../first-party"

describe("splitFirstParty", () => {
  it("names fox-mall and Medusa packages and only counts everything else", () => {
    expect(
      splitFirstParty([
        "@fox-mall/core",
        "@fox-mall/stripe-connector-plugin",
        "@medusajs/medusa/payment",
        "my-company-plugin",
        "@acme/internal",
        undefined,
      ]),
    ).toEqual({
      first_party: ["@medusajs/medusa/payment", "@fox-mall/core", "@fox-mall/stripe-connector-plugin"],
      custom_count: 2,
    })
  })

  it("deduplicates first-party names", () => {
    expect(splitFirstParty(["@fox-mall/core", "@fox-mall/core"]).first_party).toEqual(["@fox-mall/core"])
  })
})

describe("providerIdLabel", () => {
  it("keeps first-party provider ids and hides custom ones", () => {
    expect(providerIdLabel("@fox-mall/stripe-connector-plugin/providers/payout-stripe-connect", "stripe")).toBe(
      "@fox-mall/stripe-connector-plugin/providers/payout-stripe-connect#stripe",
    )
    expect(providerIdLabel("./src/providers/acme-payouts", "acme")).toBe("custom")
    expect(providerIdLabel(undefined, "x")).toBeUndefined()
  })
})
