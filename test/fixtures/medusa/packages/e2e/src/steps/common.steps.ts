import { Given, When, Then } from "../bdd"

Given("a signed-in {word}", async ({ page }, role: string) => {})
Given("the shop has {int} item(s)", async ({ page }, n: number) => {})
When(/^the user opens the (list|detail) page$/, async ({ page }, which: string) => {})
When("the user clicks save/apply", async ({ page }) => {})
Then("the page shows {string}", async ({ page }, text: string) => {})
Then("the page is empty", async ({ page }) => {})
// Given("a commented out step", () => {})
