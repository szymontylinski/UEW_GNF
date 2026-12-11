const avatars = ['🦊','🦉','🐝','🦋','🐢','🐿️','🦦','🦔','🐸','🦌','🦡','🐞','🦫','🦜','🐇','🌻','🍄','🌿','🌳','🐺']
export function playerAvatar(key:string) {
  return avatars[Number.parseInt(key.slice(0,4),16)%avatars.length] || avatars[0]
}
