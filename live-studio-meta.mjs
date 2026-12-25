/** OPTIONAL local LIVE metadata. This does not authorize transmission. */
export function normalizeStudioMeta(title='',description=''){
 if(typeof title!=='string'||typeof description!=='string')return null;
 const cleanTitle=title.trim(),cleanDescription=description.trim();
 if(cleanTitle.length>60||cleanDescription.length>240)return null;
 return {title:cleanTitle,description:cleanDescription};
}

