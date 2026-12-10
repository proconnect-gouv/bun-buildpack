Bun.serve({ fetch: () => Response.json({ bun: Bun.version }) });
