-- Phase 00 (Task 4): Metadata-driven IFRS 18 statement note references and tax classification on accounts.

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS statement_note_ref text,
  ADD COLUMN IF NOT EXISTS tax_classification text NOT NULL DEFAULT 'NONE';

ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_tax_classification_check;
ALTER TABLE accounts
  ADD CONSTRAINT accounts_tax_classification_check
    CHECK (tax_classification IN ('NONE', 'CURRENT_TAX', 'DEFERRED_TAX'));

UPDATE accounts
   SET tax_classification = CASE
         WHEN tax_classification <> 'NONE' THEN tax_classification
         WHEN sub_category = 'TAX_EXPENSE'
          AND (
            trim(code) = '5520'
            OR (
              lower(name_en) LIKE '%deferred%'
              AND lower(name_en) NOT LIKE '%current%'
              AND trim(code) <> '5610'
            )
          )
           THEN 'DEFERRED_TAX'
         WHEN sub_category = 'TAX_EXPENSE'
           THEN 'CURRENT_TAX'
         ELSE 'NONE'
       END,
       statement_note_ref = COALESCE(
         statement_note_ref,
         CASE
           WHEN trim(code) LIKE '153%' THEN 'Note 5'
           WHEN trim(code) = '1540' THEN 'Note 27'
           WHEN trim(code) LIKE '15%' THEN 'Note 4'
           WHEN trim(code) LIKE '113%' OR trim(code) LIKE '13%' THEN 'Note 6'
           WHEN trim(code) IN ('1145', '1125') THEN 'Note 9'
           WHEN trim(code) LIKE '112%' OR trim(code) LIKE '121%' THEN 'Note 7'
           WHEN trim(code) = '1140' THEN 'Note 8'
           WHEN trim(code) = '1150' THEN 'Note 10'
           WHEN trim(code) LIKE '111%' OR trim(code) LIKE '101%' OR trim(code) LIKE '102%' THEN 'Note 11'
           WHEN trim(code) LIKE '311%' OR trim(code) LIKE '310%' THEN 'Note 12'
           WHEN trim(code) LIKE '321%' OR trim(code) LIKE '320%' THEN 'Note 13'
           WHEN trim(code) LIKE '331%' OR trim(code) LIKE '330%' THEN 'Note 14'
           WHEN trim(code) = '2530' THEN 'Note 27'
           WHEN trim(code) LIKE '25%' OR trim(code) LIKE '22%' THEN 'Note 15'
           WHEN trim(code) = '2120' THEN 'Note 28'
           WHEN trim(code) LIKE '211%' THEN 'Note 16'
           WHEN trim(code) = '2130' THEN 'Note 17'
           WHEN trim(code) = '2140' THEN 'Note 18'
           WHEN trim(code) = '2141' THEN 'Note 19'
           WHEN trim(code) LIKE '215%' THEN 'Note 29'
           WHEN trim(code) LIKE '216%' THEN 'Note 30'
           WHEN trim(code) = '2170' THEN 'Note 20'
           WHEN trim(code) LIKE '41%' THEN 'Note 21'
           WHEN trim(code) LIKE '52%' THEN 'Note 22'
           WHEN trim(code) LIKE '519%' THEN 'Note 31'
           WHEN trim(code) LIKE '51%' OR trim(code) LIKE '53%' THEN 'Note 23'
           WHEN trim(code) LIKE '42%' THEN 'Note 24'
           WHEN trim(code) LIKE '54%' THEN 'Note 25'
           WHEN trim(code) LIKE '55%' THEN 'Note 26'
           ELSE NULL
         END
       );
