import { createCallerFactory, createTRPCRouter } from "~/server/api/trpc";
import { userRouter } from "~/server/api/routers/user";
import { authMethodRouter } from "~/server/api/routers/auth-method";
import { adminRouter } from "~/server/api/routers/admin";
import { settingsRouter } from "~/server/api/routers/settings";
import { warehouseRouter } from "~/server/api/routers/warehouse";
import { categoryRouter } from "~/server/api/routers/category";
import { articleRouter } from "~/server/api/routers/article";
import { stockRouter } from "~/server/api/routers/stock";
import { bookingRouter } from "~/server/api/routers/booking";
import { mailRouter } from "~/server/api/routers/mail";
import { profileRouter } from "~/server/api/routers/profile";
import { databaseRouter } from "~/server/api/routers/database";
import { stocktakeRouter } from "~/server/api/routers/stocktake";
import { kitRouter } from "~/server/api/routers/kit";
import { reservationRouter } from "~/server/api/routers/reservation";
import { apiKeyRouter } from "~/server/api/routers/api-key";
import { webhookRouter } from "~/server/api/routers/webhook";

/**
 * This is the primary router for your server.
 *
 * All routers added in /api/routers should be manually added here.
 */
export const appRouter = createTRPCRouter({
  user: userRouter,
  authMethod: authMethodRouter,
  admin: adminRouter,
  settings: settingsRouter,
  warehouse: warehouseRouter,
  category: categoryRouter,
  article: articleRouter,
  stock: stockRouter,
  booking: bookingRouter,
  mail: mailRouter,
  profile: profileRouter,
  database: databaseRouter,
  stocktake: stocktakeRouter,
  kit: kitRouter,
  reservation: reservationRouter,
  apiKey: apiKeyRouter,
  webhook: webhookRouter,
});

// export type definition of API
export type AppRouter = typeof appRouter;

/**
 * Create a server-side caller for the tRPC API.
 * @example
 * const trpc = createCaller(createContext);
 * const res = await trpc.post.all();
 *       ^? Post[]
 */
export const createCaller = createCallerFactory(appRouter);
