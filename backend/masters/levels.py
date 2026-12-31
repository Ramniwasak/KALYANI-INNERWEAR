"""Raw material has three levels, each with its own master: item type > category > sub category.

    item type      Fabric
    category       Net             stands under one item type
    sub category   Power net       stands under one category. Another category may have the same name

An item keeps all three names, so that the table items reads well. The item type always follows from the category. When a
category or a sub category moves, or a sub category gets another name, the items follow.
"""
from .models import Category, Item, SubCategory


class Levels:
    """What stands under what. Read once for each save of items."""

    def __init__(self):
        self.types = {name.lower(): kind for name, kind in Category.objects.values_list('name', 'itemType')}
        self.subs = {(category.lower(), name.lower()): name for category, name in SubCategory.objects.values_list('category', 'name')}

    def settle(self, item, refuse):
        """Fills the item type from the category, and refuses levels that do not fit. True when it changed the item."""
        was = item.itemType_id, item.subCategory1
        kind = self.types.get(item.category_id.lower())
        if kind and item.itemType_id and item.itemType_id.lower() != kind.lower():
            raise refuse(f'Category "{item.category_id}" is under the Item Type "{kind}", not under "{item.itemType_id}"')
        item.itemType_id = kind or item.itemType_id
        if item.subCategory1:
            name = self.subs.get((item.category_id.lower(), item.subCategory1.lower()))
            if name is None:
                raise refuse(f'Sub Category "{item.subCategory1}" is not under the Category "{item.category_id}"')
            item.subCategory1 = name
        return was != (item.itemType_id, item.subCategory1)


def in_sub_category(category, name):
    return Item.objects.filter(category=category, subCategory1=name)


def follow(master, rows, before):
    """After a save of categories or sub categories. `before` has the changed rows as they were: code -> {attname: value}."""
    for row in rows:
        if master == 'category' and row.itemType_id:
            Item.objects.filter(category=row.name).update(itemType=row.itemType_id)
        if master == 'subCategory' and row.code in before:
            was = before[row.code]
            kind = Category.objects.get(name=row.category_id).itemType_id
            in_sub_category(was['category_id'], was['name']).update(
                category=row.category_id, subCategory1=row.name, **({'itemType': kind} if kind else {}))
