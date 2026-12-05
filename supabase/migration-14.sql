-- "Alguém traz" e "a casa já tem" passam a valer por linha de receita, e não mais para o ingrediente inteiro.
-- src: '' = comprar, 'take' = alguém traz de casa, 'house' = a casa de lá já tem.
-- Só a quantidade daquela receita sai das compras; as outras receitas do mesmo ingrediente continuam contando.
-- src_by: quem traz (quando src = 'take'). src_done: já separou.
-- Pode rodar mais de uma vez. As colunas antigas do ingrediente (from_home, at_house) continuam valendo para o que já estava marcado.
alter table an_recipe_items add column if not exists src text not null default '';
alter table an_recipe_items add column if not exists src_by text not null default '';
alter table an_recipe_items add column if not exists src_done boolean not null default false;

-- Com src = '' (comprar), src_by passa a guardar também quem compra a parte daquela receita.
-- Sem nome na linha, continua valendo o responsável do ingrediente inteiro.

-- Itens de Levar e de Entretenimento também podem ficar como "a casa já tem": saem das listas e aparecem na aba "Tem na casa".
alter table an_extras add column if not exists at_house boolean not null default false;

-- Quantidade solta: "tenho 4 em casa e levo, o resto precisa comprar" ou "a casa tem 2".
-- Fica em an_buys como uma linha que não é compra: kind = 'take' (alguém traz) ou 'house' (a casa tem); '' = compra normal.
-- Essa quantidade sai do total a comprar. done = já separou (só para 'take').
alter table an_buys add column if not exists kind text not null default '';
alter table an_buys add column if not exists done boolean not null default false;
