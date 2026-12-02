-- Page count of the stored PDF, shown in the "report is ready" email.
-- File size is NOT duplicated: usdreports.pdf_size already holds pdf_data's
-- byte length (written by attachReportPdfAndColleges).
-- Older rows stay NULL and are filled lazily the first time they are emailed.
ALTER TABLE usdreports ADD COLUMN IF NOT EXISTS page_count integer;
ALTER TABLE usdreports DROP CONSTRAINT IF EXISTS usdreports_page_count_check;
ALTER TABLE usdreports ADD CONSTRAINT usdreports_page_count_check CHECK (page_count IS NULL OR page_count > 0);
