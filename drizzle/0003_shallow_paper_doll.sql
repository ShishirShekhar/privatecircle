CREATE TABLE "group_device_identities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"matrix_user_id" text NOT NULL,
	"matrix_device_id" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provisioned_at" timestamp with time zone,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "devices" RENAME COLUMN "matrix_device_id" TO "platform_device_id";--> statement-breakpoint
DROP INDEX "devices_user_matrix_uq";--> statement-breakpoint
ALTER TABLE "group_device_identities" ADD CONSTRAINT "group_device_identities_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_device_identities" ADD CONSTRAINT "group_device_identities_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "group_device_identity_group_device_uq" ON "group_device_identities" USING btree ("group_id","device_id");--> statement-breakpoint
CREATE UNIQUE INDEX "group_device_identity_matrix_device_uq" ON "group_device_identities" USING btree ("matrix_user_id","matrix_device_id");--> statement-breakpoint
CREATE INDEX "group_device_identity_device_status_idx" ON "group_device_identities" USING btree ("device_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "devices_user_platform_id_uq" ON "devices" USING btree ("user_id","platform_device_id");