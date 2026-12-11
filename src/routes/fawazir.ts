import { Router, type IRouter } from "express";
import { desc, eq } from "drizzle-orm";
import { db, questionsTable, responsesTable } from "@workspace/db";
import {
  CreateQuestionBody,
  DeleteQuestionParams,
  GradeResponseBody,
  GradeResponseParams,
  GetDashboardSummaryResponse,
  ListQuestionsResponse,
  ListResponsesResponse,
  SubmitResponseBody,
  UpdateQuestionBody,
  UpdateQuestionParams,
} from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/questions", async (_req, res): Promise<void> => {
  const questions = await db
    .select()
    .from(questionsTable)
    .orderBy(desc(questionsTable.createdAt));
  res.json(ListQuestionsResponse.parse(questions));
});

router.post("/questions", async (req, res): Promise<void> => {
  const parsed = CreateQuestionBody.safeParse(req.body);
  if (!parsed.success) {
    req.log.warn({ errors: parsed.error.message }, "Invalid question body");
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [question] = await db
    .insert(questionsTable)
    .values(parsed.data)
    .returning();
  res.status(201).json(question);
});

router.patch("/questions/:id", async (req, res): Promise<void> => {
  const params = UpdateQuestionParams.safeParse(req.params);
  const body = UpdateQuestionBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }

  const [question] = await db
    .update(questionsTable)
    .set(body.data)
    .where(eq(questionsTable.id, params.data.id))
    .returning();
  if (!question) {
    res.status(404).json({ error: "Question not found" });
    return;
  }
  res.json(question);
});

router.delete("/questions/:id", async (req, res): Promise<void> => {
  const params = DeleteQuestionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [question] = await db
    .delete(questionsTable)
    .where(eq(questionsTable.id, params.data.id))
    .returning();
  if (!question) {
    res.status(404).json({ error: "Question not found" });
    return;
  }
  res.sendStatus(204);
});

router.get("/responses", async (_req, res): Promise<void> => {
  const responses = await db
    .select()
    .from(responsesTable)
    .orderBy(desc(responsesTable.submittedAt));
  res.json(ListResponsesResponse.parse(responses));
});

router.post("/responses", async (req, res): Promise<void> => {
  const parsed = SubmitResponseBody.safeParse(req.body);
  if (!parsed.success) {
    req.log.warn({ errors: parsed.error.message }, "Invalid response body");
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const questions = await db.select().from(questionsTable);
  const maxScore = questions.reduce((total, question) => total + question.points, 0);
  const answers = parsed.data.answers.map((answer) => ({
    ...answer,
    points: 0,
  }));

  const [response] = await db
    .insert(responsesTable)
    .values({
      participantName: parsed.data.participantName,
      answers,
      score: 0,
      maxScore,
      status: "pending",
    })
    .returning();
  res.status(201).json(response);
});

router.delete("/responses/:id", async (req, res): Promise<void> => {
  const params = GradeResponseParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [response] = await db
    .delete(responsesTable)
    .where(eq(responsesTable.id, params.data.id))
    .returning({ id: responsesTable.id });

  if (!response) {
    res.status(404).json({ error: "Response not found" });
    return;
  }

  res.sendStatus(204);
});

router.patch("/responses/:id/grade", async (req, res): Promise<void> => {
  const params = GradeResponseParams.safeParse(req.params);
  const body = GradeResponseBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }

  const [existing] = await db
    .select()
    .from(responsesTable)
    .where(eq(responsesTable.id, params.data.id));
  if (!existing) {
    res.status(404).json({ error: "Response not found" });
    return;
  }

  const score = body.data.answers.reduce((total, answer) => total + answer.points, 0);
  const [response] = await db
    .update(responsesTable)
    .set({
      answers: body.data.answers,
      score,
      status: "graded",
    })
    .where(eq(responsesTable.id, params.data.id))
    .returning();
  res.json(response);
});

router.get("/dashboard/summary", async (_req, res): Promise<void> => {
  const [questions, responses] = await Promise.all([
    db.select().from(questionsTable),
    db.select().from(responsesTable),
  ]);
  const graded = responses.filter((response) => response.status === "graded");
  const averageScore =
    graded.length > 0
      ? graded.reduce((total, response) => total + response.score, 0) / graded.length
      : 0;
  const summary = {
    questionCount: questions.length,
    participantCount: responses.length,
    pendingCount: responses.filter((response) => response.status === "pending").length,
    averageScore: Number(averageScore.toFixed(1)),
    totalPoints: questions.reduce((total, question) => total + question.points, 0),
  };
  res.json(GetDashboardSummaryResponse.parse(summary));
});

export default router;