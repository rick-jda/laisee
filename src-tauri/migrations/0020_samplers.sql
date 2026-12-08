-- Sampler settings per connection (min-p, DRY, XTC, stop words and the
-- rest) as JSON, with the preset last picked. NULL means the connection
-- was saved before samplers existed; the app reads it as the defaults.
ALTER TABLE connection_profiles ADD COLUMN samplers TEXT;
