"use client";

import { useEffect, useState, type FormEvent } from "react";
import { type Dish, type Outlet, dishPrice, menuImageURL, money } from "../lib/catalog";
import { FoodImage, Modal, SectionTitle, type Send } from "./ui";
import { RecordTable } from "./ops-dashboard";

function DishForm({ dish, outlet, send, busy }: { dish?: Dish; outlet: Outlet; send: Send; busy: boolean }) {
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (error) return;
    const fields = Object.fromEntries(new FormData(form));
    delete fields.photoUpload;
    const result = await send(dish ? "dish" : "addDish", { ...fields, outlet: outlet.id, id: dish?.id, photoUpload: file });
    if (result && !dish) { form.reset(); setFile(undefined); setPreview(""); }
  }

  return <form className="app-form menu-editor-form" onSubmit={submit}>
    <div className="portal-form-grid">
      <label className="field">Dish name<input name="name" required maxLength={70} defaultValue={dish?.name} /></label>
      <label className="field">Food category<input name="group" required maxLength={60} placeholder="For example, Rice bowls" defaultValue={dish?.group} /></label>
      <label className="field">Meal category<select name="mealCategory" defaultValue={dish?.mealCategory ?? dish?.slots[0] ?? "Snacks"}>
        {["Breakfast", "Lunch", "Dinner", "Snacks"].map(label => <option key={label}>{label}</option>)}</select></label>
      <label className="field">Diet<select name="diet" defaultValue={dish?.veg === false ? "Non-vegetarian" : "Vegetarian"}>
        <option>Vegetarian</option><option>Non-vegetarian</option></select></label>
      <label className="field">Selling price ₹<input name="price" type="number" min={1} max={10000} required defaultValue={dish?.price} /></label>
      <label className="field">Discounted price ₹ (optional)<input name="discountedPrice" type="number" min={1} max={9999} defaultValue={dish?.discountedPrice} /></label>
      <label className="field">Available quantity<input name="stock" type="number" min={0} max={1000} required defaultValue={dish?.stock ?? 0} /></label>
      <label className="field">Availability<select name="availability" defaultValue={dish?.available === false ? "Sold out" : "Available"}>
        <option>Available</option><option>Sold out</option></select></label>
      {outlet.type === "FitMeals" && <>
        <label className="field">Protein (g)<input name="protein" type="number" min={0} max={150} defaultValue={dish?.protein} /></label>
        <label className="field">Calories per serving<input name="calories" type="number" min={1} max={2500} defaultValue={dish?.calories} /></label>
      </>}
    </div>
    <label className="field">Description<textarea name="ingredients" maxLength={550} defaultValue={dish?.ingredients} /></label>
    <div className="menu-upload">
      <div className="menu-upload-preview">
        {file && preview ? <img className="food-photo" src={preview} alt="Selected photo preview" /> : <FoodImage food={dish?.image} photo={dish?.photo} alt={dish?.name ?? "Dish photo"} />}
      </div>
      <div>
        <label className="field">{dish ? "Replace food image" : "Food image upload"}
          <input name="photoUpload" type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
            const selected = event.target.files?.[0];
            const invalid = selected && (!["image/jpeg", "image/png", "image/webp"].includes(selected.type) || selected.size > 3 * 1024 * 1024 || !selected.size);
            setError(invalid ? "Choose a JPG, PNG or WebP image up to 3 MB." : "");
            setFile(invalid ? undefined : selected);
            if (!selected || invalid) setPreview("");
          }} />
        </label>
        <p className="small muted">JPG, PNG or WebP. Up to 3 MB.</p>
        {!!menuImageURL(dish?.photo) && !file && <label><input type="checkbox" name="removePhoto" /> Remove uploaded image</label>}
      </div>
    </div>
    {error && <p className="notice" role="alert">{error}</p>}
    <button className="primary" type="submit" disabled={busy || !!error}>{dish ? "Save dish" : "Add dish"}</button>
  </form>;
}

export function MenuEditor({ outlet, send, busy }: { outlet: Outlet; send: Send; busy: boolean }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Dish>();
  const matches = outlet.menu.filter(dish => (dish.name + " " + dish.group).toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="panel">
    <SectionTitle title="Menu and inventory" />
    <label className="field">Search dishes<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
    <details className="ops-row"><summary>Add a dish</summary><DishForm outlet={outlet} send={send} busy={busy} /></details>
    <RecordTable headers={["Dish", "Price", "Stock", "Availability", "Manage"]} empty="No dishes match your search." rows={matches.map(dish => ({
      id: dish.id, cells: [
        <span className="menu-editor-name" key="name"><span><FoodImage food={dish.image} photo={dish.photo} alt="" /></span><strong>{dish.name}</strong></span>,
        money(dishPrice(dish)), dish.stock, dish.archived ? "Inactive" : dish.available === false || !dish.stock ? "Sold out" : "Available",
        <div key="manage"><details><summary>Edit dish</summary><DishForm dish={dish} outlet={outlet} send={send} busy={busy} /></details>
          <button className="text-link" disabled={busy} onClick={() => setSelected(dish)}>{dish.archived ? "Reactivate" : "Deactivate"}</button>
        </div>,
      ],
    }))} />
    {selected && <Modal title={(selected.archived ? "Reactivate " : "Deactivate ") + selected.name + "?"} close={() => setSelected(undefined)}>
      <p>{selected.archived ? "Students will be able to see this dish again." : "This removes the dish from the student menu and preserves previous orders."}</p>
      <div className="form-buttons"><button className="outline" onClick={() => setSelected(undefined)}>Cancel</button>
        <button className="primary" disabled={busy} onClick={async () => {
          if (await send("archiveDish", { id: selected.id, outlet: outlet.id, archived: !selected.archived, confirmed: true })) setSelected(undefined);
        }}>Confirm {selected.archived ? "reactivation" : "deactivation"}</button></div>
    </Modal>}
  </section>;
}
