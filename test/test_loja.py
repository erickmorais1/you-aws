import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "../agente"))
from loja import Sessao

class Compra(unittest.TestCase):
    def setUp(self):
        self.posts = []
        def falso(metodo, caminho, corpo=None):
            if metodo == "POST":
                self.posts.append(corpo)
                return {"pedidoId": "1", "status": "PENDENTE"}
            return [{"id": "a", "nome": "A", "preco": 10.5, "estoque": 20}]
        self.s = Sessao(falso)
        self.s.nova_mensagem("quero 2")
        self.s.definir("a", 2)
        self.s.revisar("Ana", "ana@ex.com")

    def test_nao_compra_sem_sim(self):
        self.assertIn("erro", self.s.finalizar())  # mesmo turno
        self.s.nova_mensagem("não, espera")
        self.assertIn("erro", self.s.finalizar())
        self.assertEqual(self.posts, [])

    def test_compra_com_sim_uma_vez(self):
        self.s.nova_mensagem("Sim, pode confirmar")
        self.assertEqual(self.s.finalizar()["status"], "PENDENTE")
        self.assertIn("erro", self.s.finalizar())
        self.assertEqual(len(self.posts), 1)

    def test_mudou_carrinho_pede_nova_confirmacao(self):
        self.s.definir("a", 3)
        self.s.nova_mensagem("sim")
        self.assertIn("erro", self.s.finalizar())

    def test_limite(self):
        self.assertIn("erro", self.s.definir("a", 11))

if __name__ == "__main__":
    unittest.main()
