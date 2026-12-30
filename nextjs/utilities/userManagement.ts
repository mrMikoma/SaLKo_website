"use server";

import { SESSION_ENDED } from "@/utilities/errorText";
import { auth } from "@/auth";
import pool from "@/utilities/db";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import * as bcrypt from "bcrypt";
import { ChangePasswordSchema } from "./definitions";
import { failedPasswordChecks } from "./loginLimits";
import { waitText } from "./rateLimit";
import { logger } from "@/utilities/logger";
import type { ActionResult } from "@/utilities/actionResult";

const log = logger.child({ module: "profile" });

// Validation schema for profile updates
const UpdateProfileSchema = z.object({
  // The name also goes into the flight log sheet, bills and CSV files
  full_name: z.string().trim().min(1, "Koko nimi vaaditaan").max(100, "Nimi on liian pitkä"),
  // The same limits as the admin's form; an empty field arrives as null
  phone: z.string().trim().max(30, "Puhelinnumero on liian pitkä").nullish(),
  address: z.string().trim().max(200, "Osoite on liian pitkä").nullish(),
  city: z.string().trim().max(100, "Kaupunki on liian pitkä").nullish(),
  postal_code: z.string().trim().max(10, "Postinumero on liian pitkä").nullish(),
});

export interface UpdateProfileState {
  errors?: {
    full_name?: string[];
    phone?: string[];
    address?: string[];
    city?: string[];
    postal_code?: string[];
    general?: string[];
  };
  status?: "success" | "error";
  message?: string;
}

/**
 * Server action to update user profile
 */
export async function updateProfile(
  _prevState: UpdateProfileState | undefined,
  formData: FormData
): Promise<UpdateProfileState> {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return {
        errors: {
          general: [SESSION_ENDED],
        },
        status: "error",
      };
    }

    // Validate form data
    const validatedFields = UpdateProfileSchema.safeParse({
      full_name: formData.get("full_name"),
      phone: formData.get("phone") || null,
      address: formData.get("address") || null,
      city: formData.get("city") || null,
      postal_code: formData.get("postal_code") || null,
    });

    if (!validatedFields.success) {
      return {
        errors: validatedFields.error.flatten().fieldErrors,
        status: "error",
      };
    }

    const { full_name, phone, address, city, postal_code } =
      validatedFields.data;

    // Update user profile in database
    await pool.query(
      "UPDATE users SET full_name = $1, phone = $2, address = $3, city = $4, postal_code = $5 WHERE id = $6",
      [full_name, phone, address, city, postal_code, session.user.id]
    );

    // Revalidate the profile page
    revalidatePath("/jasenalue/profiili");

    return {
      status: "success",
      message: "Profiili päivitetty onnistuneesti",
    };
  } catch (error) {
    log.error("Updating profile failed", { err: error });
    return {
      errors: {
        general: ["Profiilin päivitys epäonnistui. Yritä uudelleen."],
      },
      status: "error",
    };
  }
}

/** The member's choice of getting bulletins by email (utilities/bulletinMail.ts) */
export async function setBulletinEmails(enabled: boolean): Promise<ActionResult> {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return { status: "error", error: SESSION_ENDED };
    }
    await pool.query("UPDATE users SET bulletin_emails = $1 WHERE id = $2", [Boolean(enabled), session.user.id]);
    revalidatePath("/jasenalue/profiili");
    return { status: "success", result: null };
  } catch (error) {
    log.error("Changing the bulletin email choice failed", { err: error });
    return { status: "error", error: "Valinnan tallennus epäonnistui. Yritä uudelleen." };
  }
}

/**
 * Check if user profile is complete
 */
export async function isProfileComplete(): Promise<boolean> {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return false;
    }

    const result = await pool.query(
      "SELECT phone, address, city, postal_code FROM users WHERE id = $1",
      [session.user.id]
    );

    if (result.rows.length === 0) {
      return false;
    }

    const user = result.rows[0];

    // Check if all optional contact fields are filled
    return !!(user.phone && user.address && user.city && user.postal_code);
  } catch (error) {
    log.error("Checking profile completion failed", { err: error });
    return false;
  }
}

export interface ChangePasswordState {
  errors?: {
    currentPassword?: string[];
    newPassword?: string[];
    confirmPassword?: string[];
    general?: string[];
  };
  status?: "success" | "error";
  message?: string;
}

/**
 * Server action to change user password
 * Only works for users with credentials auth provider
 */
export async function changePassword(
  _prevState: ChangePasswordState | undefined,
  formData: FormData
): Promise<ChangePasswordState> {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return {
        errors: {
          general: [SESSION_ENDED],
        },
        status: "error",
      };
    }

    // Validate form data
    const validatedFields = ChangePasswordSchema.safeParse({
      currentPassword: formData.get("currentPassword"),
      newPassword: formData.get("newPassword"),
      confirmPassword: formData.get("confirmPassword"),
    });

    if (!validatedFields.success) {
      return {
        errors: validatedFields.error.flatten().fieldErrors,
        status: "error",
      };
    }

    const { currentPassword, newPassword } = validatedFields.data;

    // Get user from database
    const result = await pool.query(
      "SELECT password, auth_provider FROM users WHERE id = $1",
      [session.user.id]
    );

    if (result.rows.length === 0) {
      return {
        errors: {
          general: ["Käyttäjää ei löytynyt."],
        },
        status: "error",
      };
    }

    const user = result.rows[0];

    // Check if user has credentials auth provider
    if (user.auth_provider !== "credentials") {
      return {
        errors: {
          general: [
            "Salasanan vaihto ei ole mahdollista Google Workspace -tunnuksille.",
          ],
        },
        status: "error",
      };
    }

    // Verify current password
    if (!user.password) {
      return {
        errors: {
          general: ["Käyttäjällä ei ole salasanaa asetettuna."],
        },
        status: "error",
      };
    }

    // Counted before the comparison, in the same step as the check, so
    // requests sent at once can't all slip under the limit; a right password
    // clears the count
    const wait = failedPasswordChecks.blockedFor(session.user.id);
    if (wait > 0) {
      return {
        errors: {
          general: [`Liian monta väärää salasanaa. Yritä uudelleen ${waitText(wait)} kuluttua.`],
        },
        status: "error",
      };
    }
    failedPasswordChecks.hit(session.user.id);

    const isValidPassword = await bcrypt.compare(
      currentPassword,
      user.password
    );

    if (!isValidPassword) {
      return {
        errors: {
          currentPassword: ["Nykyinen salasana on virheellinen."],
        },
        status: "error",
      };
    }

    failedPasswordChecks.reset(session.user.id);

    // Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    // Update password in database
    // Ends every session of the account, this one too: the member logs in again
    // Only over the password that was checked: a reset link or a lock used
    // meanwhile stays in force
    const updated = await pool.query(
      `UPDATE users SET password = $1, sessions_revoked_at = NOW(), session_version = session_version + 1
       WHERE id = $2 AND password = $3 AND deactivated_at IS NULL`,
      [hashedPassword, session.user.id, user.password]
    );
    if (updated.rowCount === 0) {
      return {
        errors: {
          general: ["Tilisi tiedot muuttuivat juuri. Kirjaudu uudelleen ja yritä sitten uudestaan."],
        },
        status: "error",
      };
    }
    // A reset link made earlier would still set a password over this one
    await pool.query("DELETE FROM verification_tokens WHERE identifier = $1", [
      `password-reset:${session.user.id}`,
    ]);

    return {
      status: "success",
      message: "Salasana vaihdettu. Kirjaudu sisään uudella salasanalla.",
    };
  } catch (error) {
    log.error("Changing password failed", { err: error });
    return {
      errors: {
        general: ["Salasanan vaihto epäonnistui. Yritä uudelleen."],
      },
      status: "error",
    };
  }
}
