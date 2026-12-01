import { Given, When, Then } from '@e2e/bdd';
import * as bdd from '../bdd';

// Given('commented out {string}', async () => {});
/* Then('also commented out', async () => {}); */

Given('a signed-in {word}', async ({ page }, role: string) => {});
Given('the cart has {int} item(s)', async () => {});
When(/^the user opens the (list|detail) page$/, async () => {});
When('the user clicks save/apply', async () => {});
Then('the page shows {string}', async () => {});
Then('the page is empty', async () => {});
Then('the page shows this json', async () => {});
Given('the grid {string} lists {int} rows', async () => {});
Then(`the title is {string}`, async () => {});
Then(`not a pattern ${1}`, async () => {});
bdd.When("a user types \"quoted\"", async () => {});
Then(
  'the order {string} is placed',
  async () => {},
);
Given('{word} is on the {string} page', async () => {});
const note = "Given('in a string', 1)";
