import React, {createContext,useContext,useEffect,useState} from "react";

const Identity = createContext(null);
export function RestaurantProvider({api,children}) {
  const [restaurant,setRestaurant]=useState(null);
  useEffect(()=>{
    let mounted=true;
    api.get("/workspace/identity").then(({data})=>{if(mounted)setRestaurant(data);}).catch(()=>{});
    return ()=>{mounted=false;};
  },[api]);
  return <Identity.Provider value={{restaurant,setRestaurant}}>{children}</Identity.Provider>;
}
export const useRestaurant = () => useContext(Identity);
export function RestaurantIdentity({imageOnly=false}) {
  const {restaurant}=useRestaurant() || {};
  if (!restaurant || (imageOnly && !restaurant.image)) return null;
  return <span className="restaurant-identity">
    {restaurant.image && <img src={restaurant.image} alt={restaurant.name+" branding"}/>}
    {!imageOnly && <strong>{restaurant.name}</strong>}
  </span>;
}
