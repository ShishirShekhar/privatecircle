CREATE TABLE "group_member_identities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"matrix_user_id" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provisioned_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "group_member_identities_matrix_user_id_unique" UNIQUE("matrix_user_id")
);
--> statement-breakpoint
INSERT INTO "group_member_identities" ("id", "group_id", "user_id", "matrix_user_id", "status", "created_at")
SELECT DISTINCT ON (gdi."group_id", d."user_id") gen_random_uuid(), gdi."group_id", d."user_id", gdi."matrix_user_id", 'pending', now()
FROM "group_device_identities" gdi
JOIN "devices" d ON d."id" = gdi."device_id"
ORDER BY gdi."group_id", d."user_id", gdi."created_at", gdi."id";
--> statement-breakpoint
ALTER TABLE "group_device_identities" DROP CONSTRAINT "group_device_identities_group_id_groups_id_fk";
--> statement-breakpoint
DROP INDEX "group_device_identity_group_device_uq";--> statement-breakpoint
DROP INDEX "group_device_identity_matrix_user_uq";--> statement-breakpoint
ALTER TABLE "group_device_identities" ADD COLUMN "identity_id" uuid;--> statement-breakpoint
UPDATE "group_device_identities" gdi SET "identity_id" = (
  SELECT gmi."id" FROM "devices" d
  JOIN "group_member_identities" gmi ON gmi."group_id" = gdi."group_id" AND gmi."user_id" = d."user_id"
  WHERE d."id" = gdi."device_id"
);--> statement-breakpoint
UPDATE "group_device_identities" gdi SET "matrix_device_id" = d."platform_device_id" FROM "devices" d WHERE d."id" = gdi."device_id";--> statement-breakpoint
UPDATE "group_device_identities" SET "encrypted_access_token" = NULL, "provisioned_at" = NULL, "status" = CASE WHEN "revoked_at" IS NULL THEN 'pending' ELSE "status" END;--> statement-breakpoint
ALTER TABLE "group_device_identities" ALTER COLUMN "identity_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "group_member_identities" ADD CONSTRAINT "group_member_identities_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_member_identities" ADD CONSTRAINT "group_member_identities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "group_member_identity_group_user_uq" ON "group_member_identities" USING btree ("group_id","user_id");--> statement-breakpoint
ALTER TABLE "group_device_identities" ADD CONSTRAINT "group_device_identities_identity_id_group_member_identities_id_fk" FOREIGN KEY ("identity_id") REFERENCES "public"."group_member_identities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "group_device_identity_identity_device_uq" ON "group_device_identities" USING btree ("identity_id","device_id");--> statement-breakpoint
CREATE UNIQUE INDEX "group_device_identity_matrix_device_uq" ON "group_device_identities" USING btree ("identity_id","matrix_device_id");--> statement-breakpoint
ALTER TABLE "group_device_identities" DROP COLUMN "group_id";--> statement-breakpoint
ALTER TABLE "group_device_identities" DROP COLUMN "matrix_user_id";
