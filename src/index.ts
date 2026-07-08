import { createInMemoryContext } from "./api/context.js";
import { createServer } from "./api/server.js";

const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;

const app = createServer(createInMemoryContext());

app.listen(PORT, () => {
  console.log(`oncall-roster listening on :${PORT}`);
});
