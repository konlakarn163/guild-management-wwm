import { Router } from "express";
import { discordInteractionController } from "../controllers/discord-interaction.controller.js";

export const discordInteractionRouter = Router();

discordInteractionRouter.post("/guild-war-button", discordInteractionController.handleGuildWarButton);
