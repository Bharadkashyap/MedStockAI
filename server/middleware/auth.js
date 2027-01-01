import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { AppError, asyncHandler } from "../utils/helpers.js";
import { ROLES } from "../config/roles.js";
import { runWithHospital } from "../lib/tenant.js";

// 1) Authentication: valid JWT, active user, approved hospital. Then the rest of the request
//    runs inside the user's hospital context (see lib/tenant.js), so every query is hospital-scoped.
export const protect = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.split(" ")[1] : null;
  if (!token) throw new AppError("Please log in to continue", 401);
  const decoded = jwt.verify(token, process.env.JWT_SECRET);

  if (decoded.type && decoded.type !== "access") {
    throw new AppError(
      "Please complete two-factor verification to authenticate your session",
      401,
    );
  }
  const user = await User.findById(decoded.id).populate(
    "hospital",
    "name code status statusReason registrationNumber type address city state pincode phone email hasBloodBank approvedAt",
  );
  if (!user || !user.isActive)
    throw new AppError("Account not found or disabled", 401);
  if (user.role !== ROLES.SUPER_ADMIN) {
    if (!user.hospital)
      throw new AppError("Your account is not linked to a hospital", 403);
    if (user.hospital.status !== "approved")
      throw new AppError(
        `Your hospital is ${user.hospital.status}. Contact the system administrator.`,
        403,
      );
  }
  req.user = user;
  req.hospitalId = user.hospital?._id || null; // the id, even though user.hospital is populated
  runWithHospital(req.hospitalId, next);
});

// 2) Authorization by role: authorize('hospital_admin', 'pharmacist')
export const authorize =
  (...roles) =>
  (req, res, next) => {
    if (!roles.includes(req.user.role))
      return next(new AppError("You do not have permission to do this", 403));
    next();
  };
