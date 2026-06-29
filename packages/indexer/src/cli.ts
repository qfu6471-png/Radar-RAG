import { indexDigests } from "./indexer.js";

const result = await indexDigests();
console.log(JSON.stringify(result, null, 2));
