import { Router, type IRouter } from "express";
import healthRouter from "./health";
import fawazirRouter from "./fawazir";

const router: IRouter = Router();

router.use(healthRouter);
router.use(fawazirRouter);

export default router;
