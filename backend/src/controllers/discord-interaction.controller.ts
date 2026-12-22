import { timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { getSocketServer } from "../lib/socket.js";
import { guildWarService } from "../services/guild-war.service.js";
import { asyncHandler } from "../utils/async-handler.js";
import { HttpError } from "../utils/http-error.js";

const SITE_URL = "https://meawmeaw-wwm.konlakarn.space/";

const payloadSchema = z.object({
  discordUserId: z.string().regex(/^\d{5,25}$/),
  dayId: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  action: z.enum(["register", "reserve"]),
});

function isAuthorizedWorker(req: Request) {
  const expected = env.DISCORD_WORKER_SECRET;
  const provided = req.header("x-worker-secret");
  if (!expected || !provided) {
    return false;
  }

  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(provided);
  return (
    expectedBuffer.length === providedBuffer.length &&
    timingSafeEqual(expectedBuffer, providedBuffer)
  );
}

function toThaiErrorMessage(error: HttpError, dayId: string) {
  if (error.message === "Only ACTIVE users can register") {
    return "❌ บัญชีของคุณยังไม่ได้รับการอนุมัติ (ต้องเป็นสถานะ ACTIVE ก่อน) ติดต่อแอดมินนะ";
  }

  if (error.message === "Selected registration day is currently closed") {
    return `❌ รอบวันที่ ${dayId} ปิดลงทะเบียนแล้ว`;
  }

  if (error.message === "User not found") {
    return `❌ ไม่พบบัญชีของคุณ ล็อกอินเว็บด้วย Discord ก่อนนะ ${SITE_URL}`;
  }

  return `❌ ลงทะเบียนไม่สำเร็จ: ${error.message}`;
}

export const discordInteractionController = {
  handleGuildWarButton: asyncHandler(async (req: Request, res: Response) => {
    if (!isAuthorizedWorker(req)) {
      throw new HttpError(401, "Unauthorized");
    }

    const { discordUserId, dayId, action } = payloadSchema.parse(req.body);

    const user = await guildWarService.findUserByDiscordId(discordUserId);
    if (!user) {
      res.json({
        ok: false,
        message: `📝 คุณยังไม่ได้สมัครสมาชิก ไปสมัครที่เว็บด้วย Discord ก่อน แล้วรอแอดมินอนุมัติ (ACTIVE) จากนั้นค่อยกลับมากดลงทะเบียนนะ Meow~\n${SITE_URL}`,
      });
      return;
    }

    if (user.status === "REJECTED") {
      res.json({
        ok: false,
        message: "❌ บัญชีของคุณไม่ได้รับการอนุมัติ ติดต่อแอดมินนะ",
      });
      return;
    }

    if (user.status !== "ACTIVE") {
      res.json({
        ok: false,
        message: "⏳ บัญชีของคุณสมัครแล้ว แต่ยังรอแอดมินอนุมัติ (ACTIVE) อยู่ รออนุมัติก่อนแล้วค่อยกดลงทะเบียนอีกครั้งนะ Meow~",
      });
      return;
    }

    const userId = user.id;

    try {
      const registration =
        action === "reserve"
          ? await guildWarService.registerToReserveByDay(userId, dayId)
          : await guildWarService.registerByDay(userId, dayId);

      const io = getSocketServer();
      const roomId = `guildWar:week:${registration.week_id}`;

      io.to(roomId).emit("guildWar:registrationsUpdated", {
        weekId: registration.week_id,
        dayId,
        action: action === "reserve" ? "register-reserve" : "register",
        userId,
      });

      if (action === "reserve") {
        io.to(roomId).emit("guildWar:teamMoved", {
          weekId: registration.week_id,
          dayId,
          memberKey: registration.id,
          targetZone: "Reserve",
        });
      }

      res.json({
        ok: true,
        message:
          action === "reserve"
            ? `✅ ลงเป็นตัวสำรองวันที่ ${dayId} แล้ว Meow~`
            : `✅ ลงทะเบียนกิลด์วอร์วันที่ ${dayId} แล้ว Meow~`,
      });
    } catch (error) {
      if (error instanceof HttpError && error.statusCode < 500) {
        res.json({ ok: false, message: toThaiErrorMessage(error, dayId) });
        return;
      }
      throw error;
    }
  }),
};
