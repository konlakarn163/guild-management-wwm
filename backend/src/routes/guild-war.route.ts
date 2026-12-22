import { Router } from "express";
import { guildWarController } from "../controllers/guild-war.controller.js";

export const guildWarRouter = Router();

guildWarRouter.get("/windows/open", guildWarController.listOpen);
guildWarRouter.get("/windows", guildWarController.listWindows);
guildWarRouter.get("/teams/previous-assignments", guildWarController.getPreviousTeamAssignments);
guildWarRouter.get("/windows/:id/details", guildWarController.getWindowDetails);
guildWarRouter.post("/windows", guildWarController.createWindow);
guildWarRouter.post("/windows/:id/open", guildWarController.openWindow);
guildWarRouter.post("/windows/:id/close", guildWarController.closeWindow);
guildWarRouter.post("/windows/:id/announce", guildWarController.reannounceWindow);
guildWarRouter.delete("/windows/:id", guildWarController.deleteWindow);
guildWarRouter.post("/notices/send", guildWarController.sendCustomNotice);
guildWarRouter.post("/notices/send-image", guildWarController.sendNoticeImage);

guildWarRouter.get("/registrations/open", guildWarController.listOpen);
guildWarRouter.delete("/registrations/cleanup/previous-months", guildWarController.cleanupPreviousMonthRegistrations);
guildWarRouter.get("/registrations/:weekId", guildWarController.listByWeek);
guildWarRouter.post("/registrations", guildWarController.register);
guildWarRouter.post("/registrations/reserve", guildWarController.registerToReserve);
guildWarRouter.post("/registrations/admin", guildWarController.adminRegister);
guildWarRouter.patch("/registrations/open/availability", guildWarController.updateAvailability);
guildWarRouter.delete("/registrations/open", guildWarController.cancelOpen);
guildWarRouter.delete("/registrations/:weekId", guildWarController.cancel);
