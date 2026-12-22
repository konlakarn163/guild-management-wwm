import type { Request, Response } from "express";
import { z } from "zod";
import { getSocketServer } from "../lib/socket.js";
import { asyncHandler } from "../utils/async-handler.js";
import { HttpError } from "../utils/http-error.js";
import { normalizeWeekIdToMonday } from "../utils/week-id.js";
import { guildWarService } from "../services/guild-war.service.js";
import { discordNotifierService } from "../services/discord-notifier.service.js";

const weekSchema = z.object({
  weekId: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const availabilityFields = {
  availableFrom: timeSchema.optional(),
  availableUntil: timeSchema.optional(),
};

const dayPayloadSchema = z.object({
  dayId: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const registerPayloadSchema = z.object({
  dayId: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  ...availabilityFields,
});

const availabilityPayloadSchema = z.object({
  dayId: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  availableFrom: timeSchema,
  availableUntil: timeSchema,
});

const adminRegisterSchema = z.object({
  userId: z.string().uuid(),
  dayId: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  ...availabilityFields,
});

const toAvailability = (payload: { availableFrom?: string; availableUntil?: string }) =>
  payload.availableFrom && payload.availableUntil
    ? { availableFrom: payload.availableFrom, availableUntil: payload.availableUntil }
    : undefined;

const createWindowSchema = z.object({
  dayId: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const sendCustomNoticeSchema = z.object({
  message: z.string().min(1).max(4000),
  mentionRole: z.boolean(),
});

const sendNoticeImageSchema = z.object({
  image: z.string().min(1),
  filename: z.string().regex(/^[\w.-]{1,100}\.png$/).default("capture.png"),
  message: z.string().max(2000).optional(),
});

const windowIdSchema = z.object({
  id: z.string().uuid(),
});

const assertAdmin = (req: Request) => {
  if (!req.authUser) {
    throw new HttpError(401, "Unauthorized");
  }

  if (req.authUser.role !== "ADMIN" && req.authUser.role !== "SUPER_ADMIN") {
    throw new HttpError(403, "Forbidden");
  }
};

export const guildWarController = {
  listByWeek: asyncHandler(async (req: Request, res: Response) => {
    const { weekId: rawWeekId } = weekSchema.parse(req.params);
    const weekId = normalizeWeekIdToMonday(rawWeekId);
    const registrations = await guildWarService.listRegistrations(weekId);
    res.json(registrations);
  }),

  listOpen: asyncHandler(async (_req: Request, res: Response) => {
    const payload = await guildWarService.listOpenRegistrationData();
    const firstWindow = payload.windows[0] ?? null;
    res.json({
      windows: payload.windows,
      registrationsByDay: payload.registrationsByDay,
      window: firstWindow,
      registrations: firstWindow ? payload.registrationsByDay[firstWindow.day_id] ?? [] : [],
    });
  }),

  getPreviousTeamAssignments: asyncHandler(async (req: Request, res: Response) => {
    assertAdmin(req);
    const { dayId } = dayPayloadSchema.parse(req.query);
    const result = await guildWarService.getPreviousTeamAssignments(dayId);
    res.json(result);
  }),

  listWindows: asyncHandler(async (req: Request, res: Response) => {
    assertAdmin(req);
    const windows = await guildWarService.listRegistrationWindows();
    res.json(windows);
  }),

  getWindowDetails: asyncHandler(async (req: Request, res: Response) => {
    assertAdmin(req);
    const { id } = windowIdSchema.parse(req.params);
    const details = await guildWarService.getRegistrationWindowDetails(id);
    res.json(details);
  }),

  createWindow: asyncHandler(async (req: Request, res: Response) => {
    assertAdmin(req);
    const payload = createWindowSchema.parse(req.body);
    const window = await guildWarService.createRegistrationWindow(payload.dayId, req.authUser!.id);
    res.status(201).json(window);
  }),

  openWindow: asyncHandler(async (req: Request, res: Response) => {
    assertAdmin(req);
    const { id } = windowIdSchema.parse(req.params);
    const window = await guildWarService.setWindowOpenState(id, true);
    try {
      await guildWarService.autoRegisterOnWindowOpen(window.day_id, window.week_id);
    } catch (error) {
      console.error("Auto-register on window open failed:", error);
    }
    await discordNotifierService.notifyGuildWarWindowOpened({
      dayId: window.day_id,
      weekId: window.week_id,
      openedByUserId: req.authUser!.id,
    });
    getSocketServer().to(`guildWar:week:${window.week_id}`).emit("guildWar:registrationsUpdated", {
      weekId: window.week_id,
      dayId: window.day_id,
      action: "window-opened",
    });
    res.json(window);
  }),

  reannounceWindow: asyncHandler(async (req: Request, res: Response) => {
    assertAdmin(req);
    const { id } = windowIdSchema.parse(req.params);
    const window = await guildWarService.getRegistrationWindow(id);
    if (!window.is_open) {
      throw new HttpError(400, "Only open windows can be announced");
    }
    await discordNotifierService.announceGuildWarWindow(window.day_id);
    res.status(204).send();
  }),

  closeWindow: asyncHandler(async (req: Request, res: Response) => {
    assertAdmin(req);
    const { id } = windowIdSchema.parse(req.params);
    const window = await guildWarService.setWindowOpenState(id, false);
    getSocketServer().to(`guildWar:week:${window.week_id}`).emit("guildWar:registrationsUpdated", {
      weekId: window.week_id,
      dayId: window.day_id,
      action: "window-closed",
    });
    res.json(window);
  }),

  deleteWindow: asyncHandler(async (req: Request, res: Response) => {
    assertAdmin(req);
    const { id } = windowIdSchema.parse(req.params);
    const window = await guildWarService.deleteRegistrationWindow(id);
    getSocketServer().to(`guildWar:week:${window.week_id}`).emit("guildWar:registrationsUpdated", {
      weekId: window.week_id,
      dayId: window.day_id,
      action: "window-deleted",
    });
    res.json(window);
  }),

  cleanupPreviousMonthRegistrations: asyncHandler(async (req: Request, res: Response) => {
    assertAdmin(req);
    const result = await guildWarService.cleanupRegistrationsBeforeCurrentMonth();
    res.json(result);
  }),

  register: asyncHandler(async (req: Request, res: Response) => {
    if (!req.authUser) {
      throw new HttpError(401, "Unauthorized");
    }

    const payload = registerPayloadSchema.parse(req.body);
    const { dayId } = payload;
    const registration = await guildWarService.registerByDay(req.authUser.id, dayId, toAvailability(payload));

    getSocketServer().to(`guildWar:week:${registration.week_id}`).emit("guildWar:registrationsUpdated", {
      weekId: registration.week_id,
      dayId,
      action: "register",
      userId: req.authUser.id,
    });

    res.status(201).json(registration);
  }),

  updateAvailability: asyncHandler(async (req: Request, res: Response) => {
    if (!req.authUser) {
      throw new HttpError(401, "Unauthorized");
    }

    const payload = availabilityPayloadSchema.parse(req.body);
    const registration = await guildWarService.updateAvailabilityByDay(req.authUser.id, payload.dayId, {
      availableFrom: payload.availableFrom,
      availableUntil: payload.availableUntil,
    });

    getSocketServer().to(`guildWar:week:${registration.week_id}`).emit("guildWar:registrationsUpdated", {
      weekId: registration.week_id,
      dayId: payload.dayId,
      action: "update-availability",
      userId: req.authUser.id,
    });

    res.json(registration);
  }),

  registerToReserve: asyncHandler(async (req: Request, res: Response) => {
    if (!req.authUser) {
      throw new HttpError(401, "Unauthorized");
    }

    const payload = registerPayloadSchema.parse(req.body);
    const { dayId } = payload;
    const registration = await guildWarService.registerToReserveByDay(req.authUser.id, dayId, toAvailability(payload));
    const io = getSocketServer();
    const roomId = `guildWar:week:${registration.week_id}`;

    io.to(roomId).emit("guildWar:registrationsUpdated", {
      weekId: registration.week_id,
      dayId,
      action: "register-reserve",
      userId: req.authUser.id,
    });

    io.to(roomId).emit("guildWar:teamMoved", {
      weekId: registration.week_id,
      dayId,
      memberKey: registration.id,
      targetZone: "Reserve",
    });

    res.status(201).json(registration);
  }),

  adminRegister: asyncHandler(async (req: Request, res: Response) => {
    assertAdmin(req);

    const body = adminRegisterSchema.parse(req.body);
    const registration = await guildWarService.adminRegisterByDay(body.userId, body.dayId, toAvailability(body));

    getSocketServer().to(`guildWar:week:${registration.week_id}`).emit("guildWar:registrationsUpdated", {
      weekId: registration.week_id,
      dayId: body.dayId,
      action: "admin-register",
      userId: body.userId,
    });

    res.status(201).json(registration);
  }),

  cancelOpen: asyncHandler(async (req: Request, res: Response) => {
    if (!req.authUser) {
      throw new HttpError(401, "Unauthorized");
    }

    const { dayId } = dayPayloadSchema.parse(req.body);
    const openWindows = await guildWarService.listOpenRegistrationWindows();
    const targetWindow = openWindows.find((window) => window.day_id === dayId);
    if (!targetWindow) {
      throw new HttpError(403, "Selected registration day is currently closed");
    }

    await guildWarService.cancelByDay(req.authUser.id, dayId);

    getSocketServer().to(`guildWar:week:${targetWindow.week_id}`).emit("guildWar:registrationsUpdated", {
      weekId: targetWindow.week_id,
      dayId,
      action: "cancel",
      userId: req.authUser.id,
    });

    res.status(204).send();
  }),

  cancel: asyncHandler(async (req: Request, res: Response) => {
    if (!req.authUser) {
      throw new HttpError(401, "Unauthorized");
    }

    const { weekId: rawWeekId } = weekSchema.parse(req.params);
    const weekId = normalizeWeekIdToMonday(rawWeekId);
    const openWindow = await guildWarService.getOpenRegistrationWindow();
    if (!openWindow || openWindow.week_id !== weekId) {
      throw new HttpError(403, "You can cancel only for the currently opened registration");
    }

    await guildWarService.cancel(req.authUser.id);
    getSocketServer().to(`guildWar:week:${weekId}`).emit("guildWar:registrationsUpdated", {
      weekId,
      dayId: openWindow.day_id,
      action: "cancel",
      userId: req.authUser.id,
    });
    res.status(204).send();
  }),

  sendCustomNotice: asyncHandler(async (req: Request, res: Response) => {
    assertAdmin(req);
    const payload = sendCustomNoticeSchema.parse(req.body);
    await discordNotifierService.sendCustomNotice(payload.message, payload.mentionRole);
    res.json({ success: true });
  }),

  sendNoticeImage: asyncHandler(async (req: Request, res: Response) => {
    assertAdmin(req);
    const payload = sendNoticeImageSchema.parse(req.body);
    const image = payload.image.replace(/^data:image\/png;base64,/, "");
    await discordNotifierService.sendNoticeImage(image, payload.filename, payload.message);
    res.json({ success: true });
  }),

};
