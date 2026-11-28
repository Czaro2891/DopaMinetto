CREATE TABLE "ksef_attempts" (
	"invoice_id" uuid PRIMARY KEY NOT NULL,
	"environment" varchar(10) NOT NULL,
	"seller_nip" varchar(10) NOT NULL,
	"invoice_hash" varchar(44) NOT NULL,
	"session_reference" varchar(100),
	"invoice_reference" varchar(100),
	"state" varchar(24) DEFAULT 'claimed' NOT NULL,
	"status_code" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ksef_attempts" ADD CONSTRAINT "ksef_attempts_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE restrict ON UPDATE no action;