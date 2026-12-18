import { expect, test } from "@playwright/test";
import { today } from "../lib/catalog";

test("partner menu, expense and cafe voting update the student view", async ({ request }) => {
  await request.get("/api/campus");
  const action = async (action: string, data: object) => {
    const response = await request.post("/api/campus", { data: { action, ...data } });
    expect(response.ok()).toBeTruthy();
    return response.json();
  };
  await action("scenario", { id: "owner:campus-brew-cafe" });
  await action("dish", { outlet: "campus-brew-cafe", id: "coffee", price: 65, stock: 12 });
  await action("expense", { outlet: "campus-brew-cafe", category: "Utilities", note: "Test electricity", amount: 100 });
  const published = await action("publishPoll", { outlet: "campus-brew-cafe", slot: "Breakfast", close: "23:59", options: ["brew-poha", "brew-paratha"] });
  const poll = published.state.polls.find((row: { outlet: string; slot: string; date: string }) =>
    row.outlet === "campus-brew-cafe" && row.slot === "Breakfast" && row.date === today(1));
  expect(poll).toBeTruthy();
  await action("scenario", { id: "student" });
  const voted = await action("vote", { id: poll.id, option: 0 });
  expect(voted.state.outlets.find((row: { id: string }) => row.id === "campus-brew-cafe")
    .menu.find((row: { id: string }) => row.id === "coffee").price).toBe(65);
  expect(voted.state.polls.find((row: { id: string }) => row.id === poll.id).myVote).toBe(0);
});
