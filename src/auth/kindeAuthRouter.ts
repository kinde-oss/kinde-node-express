import type { GrantType } from "@kinde-oss/kinde-typescript-sdk";
import type { Request, Response, NextFunction, Router } from "express";
import { getRequestURL } from "../utils.js";
import { getInitialConfig, getInternalClient } from "../setup/index.js";
import express from "express";

/**
 * Extracts the redirect route from the redirectUrl provided as part of the
 * initial client configuration.
 *
 * @returns {string}
 */
export const getRedirectRoute = (): string => {
  const { redirectUrl } = getInitialConfig<GrantType.PKCE>();
  const redirectURL = new URL(redirectUrl);
  return redirectURL.pathname;
};

/**
 * Validates request query parameters for login, regsister and createOrg URLs.
 *
 * @param {object} requestQuery
 * @returns {Error | null}
 */
export const validateQueryParams = (
  requestQuery: Request["query"],
): Error | null => {
  const queryParams = ["org_code"];
  for (const param of queryParams) {
    const value = requestQuery[param];
    if (value !== undefined) {
      if (!value || typeof value !== "string") {
        const message = `Provided param '${param}' has invalid value '${value}'`;
        return new Error(message);
      }
    }
  }
  return null;
};

/**
 * Maps incoming query params for auth flow starts.
 *
 * When a valid `invitation_code` is present, passes it with `is_invitation=true`
 * via `authUrlParams`, as the SDK ignores unknown top-level options. String
 * entries of an existing `authUrlParams` object are preserved.
 *
 * @param {Request["query"]} requestQuery
 * @returns {Request["query"]}
 */
export const mapAuthFlowQueryParams = (
  requestQuery: Request["query"],
): Request["query"] => {
  const { invitation_code: rawInvitationCode, ...restQuery } = requestQuery;

  let invitationCode: string | undefined;
  if (typeof rawInvitationCode === "string") {
    invitationCode = rawInvitationCode.trim();
  } else if (
    Array.isArray(rawInvitationCode) &&
    typeof rawInvitationCode[0] === "string"
  ) {
    invitationCode = rawInvitationCode[0].trim();
  }

  if (!invitationCode) {
    return restQuery;
  }

  const authUrlParams: Record<string, string> = {};
  const { authUrlParams: rawAuthUrlParams } = restQuery;
  if (
    rawAuthUrlParams &&
    typeof rawAuthUrlParams === "object" &&
    !Array.isArray(rawAuthUrlParams)
  ) {
    for (const [key, value] of Object.entries(rawAuthUrlParams)) {
      if (typeof value === "string") {
        authUrlParams[key] = value;
      }
    }
  }

  return {
    ...restQuery,
    authUrlParams: {
      ...authUrlParams,
      invitation_code: invitationCode,
      is_invitation: "true",
    },
  };
};

/**
 * Creates login URL using internal SDK and redirects to said URL.
 *
 * @param {Request} req - The Express request object.
 * @param {Response} res - The Express response object.
 * @param {NextFunction} next - The Express next function.
 * @returns {Promise<void>}
 */
const handleLogin = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const error = validateQueryParams(req.query);
  if (error !== null) {
    res.status(400);
    return next(error);
  }

  const client = getInternalClient<GrantType.AUTHORIZATION_CODE>();
  const loginURL = await client.login(req, mapAuthFlowQueryParams(req.query));
  res.redirect(loginURL.toString());
};

/**
 * Creates Portal URL using internal SDK and redirects to said URL.
 *
 * @param {Request} req - The Express request object.
 * @param {Response} res - The Express response object.
 * @param {NextFunction} next - The Express next function.
 * @returns {Promise<void>}
 */
const handlePortal = async (req: Request, res: Response): Promise<void> => {
  const client = getInternalClient<GrantType.AUTHORIZATION_CODE>();
  const portalUrl = await client.portal(req, req.query);
  res.redirect(portalUrl.url.toString());
};

/**
 * Creates register URL using internal SDK and redirects to said URL.
 *
 * @param {Request} req - The Express request object.
 * @param {Response} res - The Express response object.
 * @param {NextFunction} next - The Express next function.
 * @returns {Promise<void>}
 */
const handleRegister = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const error = validateQueryParams(req.query);
  if (error !== null) {
    res.status(400);
    return next(error);
  }

  const client = getInternalClient<GrantType.AUTHORIZATION_CODE>();
  const registerURL = await client.register(
    req,
    mapAuthFlowQueryParams(req.query),
  );
  res.redirect(registerURL.toString());
};

/**
 * Creates createOrg logout using internal SDK and redirects to said URL.
 *
 * @param {Request} req - The Express request object.
 * @param {Response} res - The Express response object.
 * @param {NextFunction} next - The Express next function.
 * @returns {Promise<void>}
 */
const handleLogout = async (req: Request, res: Response): Promise<void> => {
  const client = getInternalClient();
  const logoutURL = await client.logout(req);
  res.redirect(logoutURL.toString());
};

/**
 * Handlers redirect from Kinde using internal SDK and redirects to siteURL,
 * if handling redirection fails, redirection is to unAuthorisedUrl.
 *
 * @param {Request} req - The Express request object.
 * @param {Response} res - The Express response object.
 * @returns {Promise<void>}
 */
const handleCallback = async (req: Request, res: Response): Promise<void> => {
  try {
    const { siteUrl } = getInitialConfig();
    const client = getInternalClient<GrantType.AUTHORIZATION_CODE>();
    const callbackURL = getRequestURL(req);
    await client.handleRedirectToApp(req, callbackURL);
    res.redirect(siteUrl);
  } catch (error) {
    console.debug("Error: ", error);
    const { unAuthorisedUrl } =
      getInitialConfig<GrantType.AUTHORIZATION_CODE>();
    res.redirect(unAuthorisedUrl);
  }
};

/**
 * Returns express Router with all the above handlers attached.
 *
 * @returns {Router}
 */
export const getAuthRouter = (): Router => {
  const redirectRoute = getRedirectRoute();
  const router = express.Router();
  router.get("/login", handleLogin);
  router.get("/portal", handlePortal);
  router.get("/logout", handleLogout);
  router.get("/register", handleRegister);
  router.get(redirectRoute, handleCallback);
  return router;
};
