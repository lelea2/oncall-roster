import { createInMemoryContext } from "../src/api/context.js";
import { createServer } from "../src/api/server.js";

const TEAM_NAMES = ["Payments", "Platform", "Growth"];
const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;

async function seed() {
  const context = createInMemoryContext();

  for (const name of TEAM_NAMES) {
    const engineerCount = 5 + Math.floor(Math.random() * 4); // 5-8
    const team = await context.teamService.createTeam({ name });

    for (let i = 0; i < engineerCount; i++) {
      const engineer = await context.engineerService.createEngineer({
        name: `${name} Engineer ${i + 1}`,
        email: `${name.toLowerCase()}.eng${i + 1}@example.com`,
      });
      await context.teamService.addMember(team.id, engineer.id);
    }

    const slots = await context.schedulingService.generateSchedule(team.id, 90, new Date());
    console.log(
      `Seeded team "${name}" (${team.id}) with ${engineerCount} engineers and ${slots.length} rotation slots.`,
    );
  }

  return context;
}

const context = await seed();
const app = createServer(context);
app.listen(PORT, () => {
  console.log(`\nSeeded oncall-roster listening on :${PORT}`);
  console.log("GET /teams to find team ids, then try /teams/:id/oncall/current, /teams/:id/oncall/schedule, etc.");
});
