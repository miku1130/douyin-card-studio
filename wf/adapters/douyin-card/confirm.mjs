// 仅校验平台返回的原始任务地址；不重写参数，不启动浏览器。
export function validConfirmation(raw){
 if(typeof raw!=='string'||raw.length>4096||!/^https:\/\/creator\.douyin\.com\//.test(raw)||/[^\x21-\x7e]|[\\#]/.test(raw))return false
 let url
 try{url=new URL(raw)}catch{return false}
 const codes=url.searchParams.getAll('cli_publish')
 if(url.origin!=='https://creator.douyin.com'||url.username||url.password||codes.length!==1||!codes[0].trim()||
    [...url.searchParams.keys()].some(k=>/redirect|callback|return_?url|next_?url/i.test(k)))return false
 return true
}
