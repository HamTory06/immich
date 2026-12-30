WITH choices AS MATERIALIZED (
 SELECT p."personGroupId" AS gid, p."ownerId" AS uid, p."faceAssetId" AS old,
        f.id AS fid, a.id AS aid, af.path, f."imageWidth" AS iw, f."imageHeight" AS ih,
        f."boundingBoxX1" AS x, f."boundingBoxY1" AS y, f."boundingBoxX2" AS r, f."boundingBoxY2" AS b,
        least(f."boundingBoxX2"-f."boundingBoxX1",f."boundingBoxY2"-f."boundingBoxY1") AS size,
        count(*) OVER (PARTITION BY p."personGroupId",a.id) AS copies,
        count(*) OVER (PARTITION BY p."personGroupId") AS n,
        (s.embedding <=> ref.embedding) AS distance
 FROM person p
 JOIN asset_face f ON f."personGroupId"=p."personGroupId" AND f."ownerId"=p."ownerId"
 JOIN asset a ON a.id=f."assetId" AND a."ownerId"=p."ownerId"
 JOIN asset_file af ON af."assetId"=a.id AND af.type='preview' AND NOT af."isEdited"
 JOIN face_search s ON s."faceId"=f.id
 JOIN face_search ref ON ref."faceId"=p."faceAssetId"
 WHERE p."ownerId"=:'owner' AND p."createdAt"=p."updatedAt" AND p."thumbnailPath"=''
   AND p.name='' AND NOT p."isFavorite" AND NOT p."isHidden" AND p."birthDate" IS NULL
   AND f."deletedAt" IS NULL AND f."isVisible" AND f."sourceType"='machine-learning'
   AND a."deletedAt" IS NULL AND NOT a."isOffline" AND a.visibility='timeline'
   AND a.status='active' AND NOT a."isEdited"
), ranked AS (
 SELECT *, row_number() OVER (PARTITION BY gid ORDER BY
   (copies=1) DESC, (distance<=0.4) DESC, least(size,320) DESC, distance, fid) AS pos
 FROM choices WHERE n>=3 AND size>=8 AND (distance<=0.5 OR fid=old)
)
SELECT row_to_json(ranked) FROM ranked WHERE pos<=3 OR fid=old ORDER BY n DESC, gid, pos;
