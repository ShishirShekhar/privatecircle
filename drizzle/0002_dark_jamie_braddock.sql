DROP INDEX "group_memberships_group_user_uq";--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "cookie_hash" text;--> statement-breakpoint
CREATE UNIQUE INDEX "group_memberships_active_group_user_uq" ON "group_memberships" USING btree ("group_id","user_id") WHERE "group_memberships"."status" = 'active';--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_cookie_hash_unique" UNIQUE("cookie_hash");
