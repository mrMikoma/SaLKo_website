-- The LAPL course flown on the motor glider, shown on /koulutus by its code
INSERT INTO price_items (section, code, name, description, price_cents, unit, note, sort_order)
VALUES ('training', 'LAPL-TMG', 'LAPL-koulutus TMG-luokkakelpuutuksella (RF 5)', 'Sisältää lennot, opettajan palkkion, verkkoteorian ja lääkärintarkastuksen.', 650000, '€', '', 185)
ON CONFLICT (code) DO NOTHING;
