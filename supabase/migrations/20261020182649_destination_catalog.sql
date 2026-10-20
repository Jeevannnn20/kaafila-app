BEGIN;
CREATE TABLE public.destinations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, country text NOT NULL, region text,
 best_months integer[] NOT NULL DEFAULT '{}' CHECK (best_months <@ ARRAY[1,2,3,4,5,6,7,8,9,10,11,12]),
 typical_daily_cost_inr integer CHECK (typical_daily_cost_inr>0), tags text[] NOT NULL DEFAULT '{}', getting_there text,
 source text NOT NULL CHECK (source IN ('curated','sample','mindcase','places')), checked_on date NOT NULL,
 notes text, UNIQUE(name,country)
);
CREATE TABLE public.stays (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), destination_id uuid NOT NULL REFERENCES public.destinations ON DELETE CASCADE,
 name text NOT NULL, kind text NOT NULL CHECK (kind IN ('hotel','hostel','homestay','villa','apartment')),
 price_per_night_inr integer NOT NULL CHECK (price_per_night_inr>0), sleeps integer NOT NULL CHECK (sleeps>0), rooms integer NOT NULL CHECK (rooms>0),
 rating numeric CHECK (rating BETWEEN 0 AND 5), tags text[] NOT NULL DEFAULT '{}', url text NOT NULL UNIQUE,
 source text NOT NULL CHECK (source IN ('curated','sample','mindcase','places')), checked_on date NOT NULL
);
CREATE INDEX stays_destination_idx ON public.stays(destination_id);
CREATE TABLE public.pois (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), destination_id uuid NOT NULL REFERENCES public.destinations ON DELETE CASCADE,
 name text, category text NOT NULL, tags text[] NOT NULL DEFAULT '{}', rating numeric CHECK (rating BETWEEN 0 AND 5),
 price_level integer CHECK (price_level BETWEEN 0 AND 4), lat numeric CHECK (lat BETWEEN -90 AND 90), lng numeric CHECK (lng BETWEEN -180 AND 180),
 place_id text NOT NULL UNIQUE, source text NOT NULL CHECK (source IN ('curated','sample','mindcase','places')), checked_on date NOT NULL
);
CREATE INDEX pois_destination_idx ON public.pois(destination_id);
CREATE TABLE public.transport_bands (
 origin_city text NOT NULL, destination_id uuid NOT NULL REFERENCES public.destinations ON DELETE CASCADE,
 mode text NOT NULL CHECK (mode IN ('flight','train','bus','cab')),
 typical_inr_low integer NOT NULL CHECK (typical_inr_low>0), typical_inr_high integer NOT NULL CHECK (typical_inr_high>=typical_inr_low),
 typical_hours numeric NOT NULL CHECK (typical_hours>0), source text NOT NULL CHECK (source IN ('curated','sample','mindcase','places')),
 checked_on date NOT NULL, notes text, PRIMARY KEY(origin_city,destination_id,mode)
);
CREATE INDEX transport_bands_destination_idx ON public.transport_bands(destination_id);
ALTER TABLE public.destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pois ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_bands ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.destinations,public.stays,public.pois,public.transport_bands FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.destinations,public.stays,public.pois,public.transport_bands TO service_role;
-- Aggregation stays in Postgres: the admin app never reads exports or reviews.
CREATE FUNCTION public.kaafila_catalog_overview() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'country',d.country,
  'stays',(SELECT count(*) FROM public.stays WHERE destination_id=d.id),
  'pois',(SELECT count(*) FROM public.pois WHERE destination_id=d.id),
  'transport_bands',(SELECT count(*) FROM public.transport_bands WHERE destination_id=d.id),
  'oldest_checked_on',(SELECT min(checked_on) FROM (
    SELECT d.checked_on UNION ALL SELECT checked_on FROM public.stays WHERE destination_id=d.id
    UNION ALL SELECT checked_on FROM public.pois WHERE destination_id=d.id
    UNION ALL SELECT checked_on FROM public.transport_bands WHERE destination_id=d.id) dates),
  'newest_checked_on',(SELECT max(checked_on) FROM (
    SELECT d.checked_on UNION ALL SELECT checked_on FROM public.stays WHERE destination_id=d.id
    UNION ALL SELECT checked_on FROM public.pois WHERE destination_id=d.id
    UNION ALL SELECT checked_on FROM public.transport_bands WHERE destination_id=d.id) dates),
  'source_mix',(SELECT coalesce(jsonb_object_agg(source,n),'{}') FROM (
    SELECT source,count(*) n FROM (
     SELECT d.source UNION ALL SELECT source FROM public.stays WHERE destination_id=d.id
     UNION ALL SELECT source FROM public.pois WHERE destination_id=d.id
     UNION ALL SELECT source FROM public.transport_bands WHERE destination_id=d.id) sources GROUP BY source) counts)
 ) ORDER BY d.name),'[]') FROM public.destinations d;
$$;
REVOKE ALL ON FUNCTION public.kaafila_catalog_overview() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.kaafila_catalog_overview() TO service_role;
COMMIT;
