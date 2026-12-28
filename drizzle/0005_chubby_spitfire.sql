DROP INDEX "group_device_identity_matrix_device_uq";--> statement-breakpoint
CREATE UNIQUE INDEX "group_device_identity_matrix_user_uq" ON "group_device_identities" USING btree ("matrix_user_id");